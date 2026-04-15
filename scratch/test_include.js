const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testInclude() {
  try {
    console.log('Probando include: { subcategories: true }...');
    const result = await prisma.categories.findMany({
      where: { is_active: true },
      include: { subcategories: true },
      take: 1
    });
    console.log('¡ÉXITO! Datos cargados:', JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('ERROR FATAL:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

testInclude();
