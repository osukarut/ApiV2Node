import prisma from '../lib/prisma';
import { sendOrderCancelledEmail } from './emailService';

/**
 * Robot de Limpieza de Pedidos
 * Cancela órdenes PENDING que tengan más de 48 horas y restaura el stock.
 * Equivalente al background task del app/main.py de FastAPI.
 */
export async function cancelPendingOrders() {
  const siteConfig = await prisma.site_config.findFirst();
  const reservationHours = siteConfig?.stock_reservation_hours || 48;
  
  const deadline = new Date();
  deadline.setHours(deadline.getHours() - reservationHours);

  // Buscar órdenes pendientes vencidas
  const expiredOrders = await prisma.sales.findMany({
    where: {
      payment_status: 'pending',
      created_at: { lte: deadline } as any,
    },
    include: {
      sale_details: { include: { products: true } },
      users: true,
    },
  });

  if (expiredOrders.length === 0) {
    // console.log('[CRON] No hay pedidos pendientes vencidos.');
    return;
  }

  for (const sale of expiredOrders) {
    // 1. Cancelar la orden
    await prisma.sales.update({
      where: { id: sale.id },
      data: { payment_status: 'cancelled' },
    });

    // 2. Restaurar stock de cada ítem
    for (const item of (sale as any).sale_details) {
      if (item.product_id) {
        await prisma.products.update({
          where: { id: item.product_id },
          data: { stock: { increment: item.quantity } },
        });
      }
    }

    // 3. Crear notificación admin
    await prisma.notifications.create({
      data: {
        title: 'Pedido cancelado automáticamente',
        message: `El pedido #${sale.reference || 'N/A'} de ${(sale as any).users.email} fue cancelado por falta de pago (+48h). Stock restaurado.`,
        type: 'Pedido Cancelado',
        target_role: 'admin',
        link: '/admin/pedidos',
      },
    });
    
    // 4. Enviar correo al cliente
    sendOrderCancelledEmail(
      (sale as any).users.email,
      (sale as any).users.full_name || (sale as any).users.email,
      sale.reference || 'N/A',
      'no se recibió el pago en el tiempo límite de 48 horas'
    ).catch(console.error);
    
    // console.log(`[CRON] Pedido #${sale.reference || 'N/A'} cancelado y stock restaurado.`);
  }

  // console.log(`[CRON] ${expiredOrders.length} pedido(s) cancelados.`);
}
