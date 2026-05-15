const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function auditCatalog() {
  try {
    const total = await prisma.products.count();
    const active = await prisma.products.count({ where: { is_active: true } });
    const orphanCategories = await prisma.products.count({ where: { category_id: null } });
    const legacyOnly = await prisma.products.count({ 
      where: { 
        category_id: null, 
        category_name_legacy: { not: null } 
      } 
    });

    console.log('--- INTEGRIDAD DEL CATÁLOGO ---');
    console.log(`Total de Productos: ${total}`);
    console.log(`Productos Activos: ${active}`);
    console.log(`Productos sin Categoría (V2): ${orphanCategories}`);
    console.log(`Productos solo con Categoría Legada (V1): ${legacyOnly}`);

    const stockSummary = await prisma.products.aggregate({
      _sum: { stock: true }
    });
    console.log(`Suma total de Stock: ${stockSummary._sum.stock}`);

    // Verificar si hay categorías duplicadas por nombre/slug
    const cats = await prisma.categories.findMany();
    console.log('\n--- AUDITORÍA DE CATEGORÍAS ---');
    console.log(`Total Categorías en DB: ${cats.length}`);
    
  } catch (err) {
    console.error('Error en auditoría:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

auditCatalog();
