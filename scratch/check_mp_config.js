const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function checkConfig() {
  try {
    const configs = await prisma.payment_config.findMany();
    console.log('--- CONFIGURACIONES DE PAGO ENCONTRADAS ---');
    configs.forEach(c => {
      console.log(`ID: ${c.id}`);
      console.log(`Proveedor: ${c.provider}`);
      console.log(`Activo: ${c.is_active}`);
      console.log(`Public Key: ${c.public_key ? 'PRESENTE' : 'AUSENTE'}`);
      console.log(`Access Token: ${c.access_token ? 'PRESENTE (' + c.access_token.substring(0, 10) + '...)' : 'AUSENTE'}`);
      console.log('------------------------------------------');
    });
  } catch (err) {
    console.error('Error al leer tabla:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

checkConfig();
