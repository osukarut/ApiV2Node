const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function auditSales() {
  try {
    const totalSales = await prisma.sales.count();
    const approvedSales = await prisma.sales.count({ where: { payment_status: 'approved' } });
    const recordsInPayments = await prisma.payments.count();
    const salesInCash = await prisma.sales_cash.count();

    console.log('--- ESTADÍSTICAS DE VENTAS ---');
    console.log(`Total de Ventas (Sales): ${totalSales}`);
    console.log(`Ventas Aprobadas en Sales: ${approvedSales}`);
    console.log(`Registros en Tabla Payments: ${recordsInPayments}`);
    console.log(`Registros en Tabla Sales_Cash (Tienda): ${salesInCash}`);

    const orphanedPayments = await prisma.sales.count({
      where: {
        payment_status: 'approved',
        payments: { is: null },
        sales_cash: { is: null }
      }
    });
    console.log(`Ventas 'Aprobadas' sin registro de transacción contable: ${orphanedPayments}`);

    // Verificar si hay órdenes duplicadas por referencia
    const dups = await prisma.$queryRaw`SELECT reference, COUNT(*) as count FROM sales WHERE reference IS NOT NULL GROUP BY reference HAVING count > 1`;
    console.log('\n--- ÓRDENES DUPLICADAS ---');
    console.log(dups);

  } catch (err) {
    console.error('Error en auditoría:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

auditSales();
