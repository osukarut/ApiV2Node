const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function clean() {
  const orderIds = [155, 156, 157, 158, 159, 160, 161, 162, 163];
  console.log(`[CLEANUP] Iniciando limpieza de órdenes: ${orderIds.join(', ')}`);

  try {
    for (const id of orderIds) {
      // 1. Obtener detalles para restaurar stock
      const sale = await prisma.sales.findUnique({
        where: { id },
        include: { sale_details: true }
      });

      if (sale) {
        console.log(`[CLEANUP] Procesando orden #${id}...`);
        
        // 2. Restaurar Stock
        for (const detail of sale.sale_details) {
          if (detail.product_id) {
            await prisma.products.update({
              where: { id: detail.product_id },
              data: { stock: { increment: detail.quantity } }
            });
            console.log(`   - Stock restaurado para producto ID ${detail.product_id}: +${detail.quantity}`);
          }
        }

        // 3. Eliminar detalles
        await prisma.sale_details.deleteMany({ where: { sale_id: id } });

        // 4. Eliminar Pagos relacionados (si existen)
        await prisma.payments.deleteMany({ where: { sale_id: id } });
        await prisma.sales_cash.deleteMany({ where: { sale_id: id } });

        // 5. Eliminar la venta
        await prisma.sales.delete({ where: { id } });
        console.log(`   - Orden #${id} eliminada.`);

        // 6. Eliminar Notificaciones relacionadas
        const notifResult = await prisma.notifications.deleteMany({
          where: {
            OR: [
              { message: { contains: `#${id}` } },
              { link: { contains: `id=${id}` } },
              { link: { contains: `/${id}` } }
            ]
          }
        });
        console.log(`   - ${notifResult.count} notificaciones eliminadas para la orden #${id}.`);
      } else {
        console.log(`[CLEANUP] Orden #${id} no encontrada, saltando.`);
      }
    }

    console.log('[CLEANUP] Limpieza completada con éxito.');
  } catch (error) {
    console.error('[CLEANUP] Error durante la limpieza:', error);
  } finally {
    await prisma.$disconnect();
  }
}

clean();
