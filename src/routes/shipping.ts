import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import { createNotification } from '../services/notificationService';

export const shippingRouter = Router();

// ─── POST /api/v1/shipping/quote (COTIZACIÓN AUTOMÁTICA) ──────
// "?"?"? GET /api/v1/shipping/repartidors (Para asignacin en envos) "?"?"?
shippingRouter.get('/repartidors', authenticate, requirePermission('shipping:view'), async (req: Request, res: Response) => {
  try {
    const repartidors = await prisma.users.findMany({
      where: {
        role_rel: { name: 'repartidor' },
        is_active: true
      },
      select: { id: true, email: true, full_name: true }
    });
    return res.json(repartidors);
  } catch (error: any) {
    return res.status(500).json({ detail: 'Error al obtener repartidores' });
  }
});

shippingRouter.post('/quote', async (req: Request, res: Response) => {
  const { zip, subtotal, total } = req.body;
  const amount = Number(subtotal || total || 0);
  const cleanZip = String(zip || '').trim();

  try {
    // 1. Buscar todas las zonas activas
    const zones = await prisma.shipping_zones.findMany({ where: { is_active: true } });

    // 2. Encontrar la zona que coincida con el CP
    let matchedZone = zones.find(zone => {
      // Por lista explícita
      if (zone.postal_codes) {
        const list = zone.postal_codes.split(',').map(cp => cp.trim());
        if (list.includes(cleanZip)) return true;
      }
      // Por rango numérico
      if (zone.cp_start && zone.cp_end) {
        const start = parseInt(zone.cp_start);
        const end = parseInt(zone.cp_end);
        const current = parseInt(cleanZip);
        if (current >= start && current <= end) return true;
      }
      return false;
    });

    // 3. Si no hay zona, aplicamos tarifa por defecto desde SITE_CONFIG o Zona "Nacional"
    if (!matchedZone) {
      const nationalZone = await prisma.shipping_zones.findFirst({ where: { name: { contains: 'Nacional' }, is_active: true } });
      const siteConfig = await prisma.site_config.findFirst();

      return res.json({
        shipping_cost: nationalZone?.standard_rate || 150,
        zone_name: nationalZone?.name || 'Nacional (Default)',
        free_shipping: false,
        reason: nationalZone ? `Tarifa base configurada.` : 'Tarifa estÃ¡ndar nacional (Fallback).'
      });
    }

    // 4. Calcular si es gratis por monto mínimo
    const isFree = matchedZone.min_amount_free ? amount >= matchedZone.min_amount_free : false;
    const finalCost = isFree ? 0 : (matchedZone.standard_rate || 0);

    return res.json({
      shipping_cost: finalCost,
      zone_id: matchedZone.id,
      zone_name: matchedZone.name,
      free_shipping: isFree,
      min_amount_for_free: matchedZone.min_amount_free,
      reason: isFree ? `¡Envío gratis por superar $${matchedZone.min_amount_free}!` : `Tarifa para ${matchedZone.name}`
    });

  } catch (error: any) {
    console.error('[QUOTE ERROR]', error);
    return res.status(500).json({ detail: 'Error al calcular el envío' });
  }
});

// ─── GET /api/v1/shipping/shipments (LOGÍSTICA BASADA EN VENTAS REALES) ───
shippingRouter.get('/shipments', authenticate, requirePermission('shipping:view'), async (req: Request, res: Response) => {
  const { status, search } = req.query;

  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    // CONSULTAMOS DIRECTAMENTE LAS VENTAS (SALES)
    // Esto garantiza que el #135 aparezca porque es una Venta existente.
    const salesOrders = await prisma.sales.findMany({
      where: {
        created_at: { gte: thirtyDaysAgo },
        // Si el usuario filtra por estatus, lo buscamos en shipping_status de la venta
        ...(status && status !== 'all' ? { shipping_status: String(status).toLowerCase() } : {}),
        // Filtro por búsqueda (ID o Email)
        ...(search ? {
          OR: [
            !isNaN(Number(search)) ? { id: Number(search) } : null,
            { users: { email: { contains: String(search) } } }
          ].filter(Boolean) as any
        } : {})
      },
      include: {
        users: { select: { id: true, email: true, full_name: true, phone: true } },
        sale_details: {
          include: { products: { select: { name: true, sku: true } } }
        },
        shipments: true // Traemos la guía si ya se creó una
      },
      orderBy: { created_at: 'desc' },
    });

    // Mapeamos al formato que el Frontend espera para no romper nada
    const formatted = salesOrders.map(sale => ({
      id: sale.shipments?.id || 0, // ID técnico de logística (0 si no se ha gestionado)
      sale_id: sale.id, // ID QUE IMPORTA: El del Pedido (#135)
      status: (sale.shipping_status || 'pending').toUpperCase(),
      delivery_type: sale.delivery_type,
      tracking_code: sale.tracking_number || sale.shipments?.tracking_code,
      carrier: sale.tracking_company || sale.shipments?.carrier,
      dest_address: sale.shipping_address,
      created_at: sale.created_at,
      sales: {
        ...sale,
        total_amount: Number(sale.total_amount),
        // FUSIONAMOS NOTAS: Financieras (sale.notes) + Logsticas (shipment.notes)
        all_notes: `${sale.notes || ""}\n${sale.shipments?.notes || ""}`.trim(),
        sale_details: sale.sale_details.map(d => ({
          ...d,
          unit_price: Number(d.unit_price),
          subtotal: Number(d.subtotal)
        }))
      }
    }));

    return res.json(formatted);
  } catch (error: any) {
    // console.error("[SHIPPING SYNC ERROR]:", error.message);
    return res.status(500).json({ detail: 'Error al sincronizar con Pedidos' });
  }
});

// ─── PUT /api/v1/shipping/:id/status (Actualización Unificada) ──────────────
// NOTA: :id puede ser el shipment_id o si es 0, usamos el sale_id del cuerpo
shippingRouter.put('/:id/status', authenticate, requirePermission('shipping:manage'), async (req: Request, res: Response) => {
  const shipmentId = Number(req.params.id);
  const { status, tracking_code, carrier, notes, sale_id, shipping_cost } = req.body;
  const upperStatus = String(status).toUpperCase();
  const finalSaleId = sale_id || null;

  try {
    // Si el ID es 0, es un envío nuevo para una venta existente
    let targetSaleId = finalSaleId;
    if (shipmentId > 0) {
      const s = await prisma.shipments.findUnique({ where: { id: shipmentId } });
      if (s) targetSaleId = s.sale_id;
    }

    if (!targetSaleId) return res.status(400).json({ detail: "ID de Pedido no proporcionado" });

    const result = await prisma.$transaction(async (tx) => {
      // 0. Obtener estado actual para la bitácora acumulativa
      const currentShipment = await tx.shipments.findUnique({ where: { sale_id: targetSaleId } });
      const userName = req.user!.full_name || req.user!.email;
      const userRole = req.user!.role.toUpperCase();
      const timestamp = new Date().toLocaleString('es-MX', { hour12: false });

      const statusLabels: Record<string, string> = {
        'PROCESSING': 'EMPAQUETADO/PREPARACIÓN',
        'SHIPPED': 'ENVIADO/DESPACHADO',
        'PICKUP': 'LISTO EN MOSTRADOR',
        'DELIVERED': 'ENTREGADO AL CLIENTE',
        'RETURNED': 'DEVUELTO A ALMACÉN',
        'CANCELLED': 'ORDEN CANCELADA'
      };

      const actionLabel = statusLabels[upperStatus] || upperStatus;
      const logEntry = `[${timestamp}] FASE: ${actionLabel} - Responsable: ${userName} (${userRole})`;
      const noteToSave = notes ? `${notes}\n---\n${logEntry}` : logEntry;

      const finalNotes = currentShipment?.notes
        ? `${currentShipment.notes}\n${noteToSave}`
        : noteToSave;

      // 1. Asegurar registro en Shipments
      const shipment = await tx.shipments.upsert({
        where: { sale_id: targetSaleId },
        create: {
          sale_id: targetSaleId,
          status: upperStatus,
          tracking_code,
          carrier,
          notes: finalNotes,
          shipping_cost: shipping_cost ? Number(shipping_cost) : undefined
        },
        update: {
          status: upperStatus,
          tracking_code,
          carrier,
          notes: finalNotes,
          shipping_cost: shipping_cost ? Number(shipping_cost) : undefined,
          updated_at: new Date()
        }
      });

      // 2. Sincronizar VENTA (Lo que el cliente ve)
      await tx.sales.update({
        where: { id: targetSaleId },
        data: {
          shipping_status: upperStatus.toLowerCase(),
          tracking_company: carrier,
          tracking_number: tracking_code,
          updated_at: new Date()
        }
      });

      return shipment;
    });

    // ─── SISTEMA DE NOTIFICACIONES GOBERNABLES (Desde Panel de Control) ───
    try {
      const saleWithUser = await prisma.sales.findUnique({
        where: { id: targetSaleId },
        include: { users: true }
      });

      if (saleWithUser) {
        // 1. NOTIFICACIÓN AL CLIENTE (Siempre personal)
        if (upperStatus === 'SHIPPED') {
          createNotification({
            title: '¡Tu pedido va en camino!',
            message: `La orden #${targetSaleId} ha salido de nuestro almacén.`,
            type: 'Envío en Ruta',
            userId: saleWithUser.user_id,
            link: '/profile'
          });
        } else if (upperStatus === 'PICKUP') {
          createNotification({
            title: 'Listo para Recolección',
            message: `Tu pedido #${targetSaleId} ya te espera en nuestra sucursal.`,
            type: 'Listo para Pick-up',
            userId: saleWithUser.user_id,
            link: '/profile'
          });
        }

        // 2. NOTIFICACIÓN AL STAFF (Gobernada por el Panel /admin/notifications-control)
        if (upperStatus === 'DELIVERED') {
          // El servicio buscará qué roles tienen habilitado 'Entrega Final'
          createNotification({
            title: '¡Venta Entregada!',
            message: `El pedido #${targetSaleId} ha sido entregado satisfactoriamente.`,
            type: 'Entrega Final',
            link: '/admin/envios'
          });
        } else if (upperStatus === 'RETURNED') {
          // El servicio buscará qué roles tienen habilitado 'Incidencia Logística'
          createNotification({
            title: '⚠️ Incidencia: Paquete regresó',
            message: `Atención: El pedido #${targetSaleId} tuvo una incidencia y regresó al almacén.`,
            type: 'Incidencia Logística',
            link: '/admin/envios'
          });
        }
      }
    } catch (notifErr) {
      console.warn('[NOTIF ERROR] No se pudo procesar la notificación gobernada:', notifErr);
    }

    return res.json(result);
  } catch (error: any) {
    // console.error("[STATUS UPDATE ERROR]:", error.message);
    return res.status(500).json({ detail: error.message });
  }
});

// ─── GET /api/v1/shipping/:id ────────────────────────────────
shippingRouter.get('/:id', authenticate, async (req: Request, res: Response) => {
  const shipment = await prisma.shipments.findUnique({
    where: { id: Number(req.params.id) },
    include: {
      sales: {
        include: {
          users: { select: { id: true, email: true, full_name: true, rfc: true } },
          sale_details: { include: { products: true } },
        },
      },
    },
  });
  if (!shipment) return res.status(404).json({ detail: 'Envío no encontrado' });
  return res.json(shipment);
});
