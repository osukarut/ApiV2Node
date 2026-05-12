import prisma from '../lib/prisma';
import { sendEmail } from './emailService';


export const runCrmRetentionEngine = async () => {
    try {
        console.log("[CRM ENGINE] Iniciando escaneo del embudo de ventas...");

        // 1. Verificar si el CRM está encendido
        const siteConfig = await prisma.site_config.findFirst();
        if (!siteConfig?.enable_crm) {
            console.log("[CRM ENGINE] El módulo CRM está apagado. Deteniendo motor.");
            return;
        }

        const enableCoupons = siteConfig.enable_coupons;
        // FIX 7 y 8 — Valores desde site_config en lugar de hardcodeados
        const discountPercent = Number((siteConfig as any).crm_discount_percent ?? 5);
        const expiryDays = Number((siteConfig as any).crm_coupon_expiry_days ?? 3);


        // 2. Buscar Carritos Abandonados (Más de 24 horas y sin orden de compra completada)
        const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        
        // Obtenemos los carritos que se actualizaron hace más de 24 horas
        // y que pertenecen a usuarios identificados (user_id no nulo)
        const abandonedCarts = await prisma.carts.findMany({
            where: {
                updated_at: {
                    lte: twentyFourHoursAgo
                },
                user_id: {
                    not: null
                }
            },
            include: {
                users: true,
                cart_items: {
                    include: {
                        products: true
                    }
                }
            }
        });

        if (abandonedCarts.length === 0) {
            console.log("[CRM ENGINE] No hay carritos abandonados detectados.");
            return;
        }

        console.log(`[CRM ENGINE] Detectados ${abandonedCarts.length} carritos potenciales. Validando...`);

        for (const cart of abandonedCarts) {
            if (!cart.users || !cart.users.email) continue;
            
            // Verificar si el usuario ya hizo una compra recientemente para este carrito
            // Asumimos que si hay una orden pagada o procesando del usuario en las últimas 48 horas, 
            // probablemente no sea un abandono real o ya compró.
            const recentOrder = await prisma.sales.findFirst({
                where: {
                    user_id: cart.users.id,
                    created_at: { gte: twentyFourHoursAgo },
                    payment_status: { not: 'failed' }
                }
            });

            if (recentOrder) {
                // Ya compró, vaciamos el carrito fantasma
                await prisma.cart_items.deleteMany({ where: { cart_id: cart.id } });
                await prisma.carts.delete({ where: { id: cart.id } });
                continue;
            }

            // Verificar en la Bitácora (CrmEvent) si ya le enviamos un correo por abandono de carrito esta semana
            const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            const alreadySent = await prisma.crm_logs.findFirst({
                where: {
                    user_id: cart.users.id,
                    campaign_type: 'abandoned_cart_24h',
                    created_at: { gte: oneWeekAgo }
                }
            });

            if (alreadySent) {
                console.log(`[CRM ENGINE] Usuario ${cart.users.email} ya recibió recordatorio de carrito recientemente.`);
                continue;
            }

            // 3. Ejecutar Estrategia de Rescate
            let emailBody = '';
            let discountCode = '';

            const itemsHtml = cart.cart_items.map(i => `<li>${i.quantity}x ${i.products.name}</li>`).join('');

            if (enableCoupons) {
                // Generar Cupón Dinámico
                discountCode = `RESCATE-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
                
                await prisma.coupons.create({
                    data: {
                        code: discountCode,
                        type: 'percentage',
                        value: discountPercent,
                        usage_limit: 1,
                        expires_at: new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000),
                        is_active: true
                    }
                });

                emailBody = `
                    <h2>¡Hola ${cart.users.full_name || 'Doctor'}!</h2>
                    <p>Notamos que dejaste algunos artículos importantes en tu carrito de Biosäni.</p>
                    <ul>${itemsHtml}</ul>
                    <p>Sabemos que tu tiempo es valioso. Para ayudarte a completar tu equipamiento, te hemos activado un cupón de <strong>${discountPercent}% de descuento</strong> exclusivo para ti.</p>
                    <p>Usa el código: <strong>${discountCode}</strong> en el checkout.</p>
                    <p>El código expira en ${expiryDays} días.</p>
                `;
            } else {
                emailBody = `
                    <h2>¡Hola ${cart.users.full_name || 'Doctor'}!</h2>
                    <p>Notamos que dejaste artículos esenciales en tu carrito de Biosäni.</p>
                    <ul>${itemsHtml}</ul>
                    <p>El stock de estos productos es limitado y se agota rápidamente. Regresa a nuestra tienda para asegurar tus suministros antes de que se terminen.</p>
                `;
            }

            // Enviar Correo
            try {
                await sendEmail(cart.users.email, "Dejaste algo en tu carrito de Biosäni", emailBody);
                
                // Registrar en Bitácora
                await prisma.crm_logs.create({
                    data: {
                        user_id: cart.users.id,
                        contact_info: cart.users.email,
                        channel: 'email',
                        campaign_type: 'abandoned_cart_24h',
                        status: 'sent'
                    }
                });
                
                console.log(`[CRM ENGINE] Correo de rescate enviado a ${cart.users.email}`);
            } catch (err) {
                console.error(`[CRM ENGINE] Error enviando correo a ${cart.users.email}`, err);
                await prisma.crm_logs.create({
                    data: {
                        user_id: cart.users.id,
                        contact_info: cart.users.email,
                        channel: 'email',
                        campaign_type: 'abandoned_cart_24h',
                        status: 'failed'
                    }
                });
            }
        }
        
        console.log("[CRM ENGINE] Escaneo completado.");
    } catch (error) {
        console.error("[CRM ENGINE] Error fatal en el motor de retención:", error);
    }
};
