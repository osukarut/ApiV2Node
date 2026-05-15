const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function checkImages() {
  try {
    const products = await prisma.products.findMany({
      select: { id: true, name: true, image_url: true },
      take: 20
    });
    
    console.log('--- AUDITORÍA DE IMÁGENES DE PRODUCTOS ---');
    products.forEach(p => {
      const status = (!p.image_url) ? 'VACÍO (Null/Empty)' : 
                     (p.image_url === 'null' || p.image_url === 'undefined') ? '⚠️ CORRUPTO (String literal)' :
                     'TIENE VALOR';
      console.log(`[ID ${p.id}] ${p.name.padEnd(30)} | URL: ${String(p.image_url).padEnd(40)} | Estatus: ${status}`);
    });

  } catch (err) {
    console.error('Error:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

checkImages();
