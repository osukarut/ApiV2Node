const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function cleanOrphanCategories() {
  try {
    console.log('--- Iniciando Auditoría de Integridad ---');
    
    // 1. Obtener todas las categorías válidas
    const categories = await prisma.categories.findMany({ select: { category_id: true } });
    const validIds = categories.map(c => c.category_id);
    console.log(`Categorías válidas encontradas: ${validIds.length}`);

    // 2. Buscar productos con category_id que no esté en la lista
    const products = await prisma.products.findMany({
      where: {
        category_id: {
          notIn: validIds,
          not: null
        }
      },
      select: { id: true, name: true, category_id: true }
    });

    console.log(`Productos "huérfanos" detectados: ${products.length}`);

    if (products.length > 0) {
      for (const p of products) {
        console.log(`[LIMPIEZA] Producto #${p.id} (${p.name}) tenía category_id ${p.category_id}. Seteando a NULL.`);
      }

      // 3. Limpiar los huérfanos
      const updateResult = await prisma.products.updateMany({
        where: {
          category_id: {
            notIn: validIds,
            not: null
          }
        },
        data: {
          category_id: null
        }
      });
      console.log(`Resultado: ${updateResult.count} productos actualizados.`);
    }

    console.log('--- Auditoría Finalizada con Éxito ---');
  } catch (err) {
    console.error('Error durante la limpieza:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

cleanOrphanCategories();
