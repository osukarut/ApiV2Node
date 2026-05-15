
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function check() {
  const products = await prisma.products.findMany({
    where: { is_active: true, stock: { gt: 0 } },
    select: { id: true, name: true, price: true, stock: true }
  });

  console.log('--- Top 10 Productos por Valor en Almacén ---');
  const sorted = products
    .map(p => ({
      ...p,
      total: Number(p.price) * p.stock
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  console.table(sorted);
  
  const grantTotal = sorted.reduce((sum, p) => sum + p.total, 0);
  console.log('Suma de los Top 10:', grantTotal);
  
  const allTotal = products.reduce((sum, p) => sum + (Number(p.price) * p.stock), 0);
  console.log('Suma TOTAL de todos los activos con stock:', allTotal);

  await prisma.$disconnect();
}

check();
