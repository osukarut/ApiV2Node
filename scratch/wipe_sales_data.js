const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function wipeSalesData() {
  console.log('--- INICIANDO LIMPIEZA TOTAL DE DATOS TRANSACCIONALES ---');
  try {
    // 1. Notificaciones relacionadas con ventas
    const notifCount = await prisma.notifications.deleteMany({
      where: {
        OR: [
          { type: { contains: 'Venta' } },
          { type: { contains: 'Orden' } },
          { type: { contains: 'Pago' } },
          { message: { contains: 'pedido' } },
          { message: { contains: 'orden' } }
        ]
      }
    });
    console.log(`- Notificaciones eliminadas: ${notifCount.count}`);

    // 2. Envíos (Shipments)
    const shipmentCount = await prisma.shipments.deleteMany({});
    console.log(`- Envíos (Shipments) eliminados: ${shipmentCount.count}`);

    // 3. Detalles de Venta (Sale_Details)
    const detailsCount = await prisma.sale_details.deleteMany({});
    console.log(`- Detalles de productos eliminados: ${detailsCount.count}`);

    // 4. Pagos (Payments y Sales_Cash)
    const paymentCount = await prisma.payments.deleteMany({});
    const cashCount = await prisma.sales_cash.deleteMany({});
    console.log(`- Transacciones de pago eliminadas: ${paymentCount.count + cashCount.count}`);

    // 5. Ventas (Sales) - Raíz de todo
    const salesCount = await prisma.sales.deleteMany({});
    console.log(`- Ventas (Sales) eliminadas: ${salesCount.count}`);

    // 6. Logs de transacciones
    const logCount = await prisma.transaction_logs.deleteMany({
      where: { module: 'sales' }
    });
    console.log(`- Logs de ventas eliminados: ${logCount.count}`);

    console.log('\n✅ LIMPIEZA COMPLETADA EXITOSAMENTE');
  } catch (err) {
    console.error('❌ ERROR CRÍTICO EN LIMPIEZA:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

wipeSalesData();
