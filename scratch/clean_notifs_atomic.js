const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function cleanNotificationConfigs() {
  console.log('--- INICIANDO LIMPIEZA DE NOTIFICATION_CONFIGS ---');

  // 1. Unificar roles: customer -> cliente
  console.log('Unificando customer -> cliente...');
  await prisma.notification_configs.updateMany({
    where: { role: 'customer' },
    data: { role: 'cliente' }
  });

  // 2. Obtener todos los registros para limpiar duplicados
  const allConfigs = await prisma.notification_configs.findMany({
    orderBy: { id: 'asc' }
  });

  const seen = new Set();
  const idsToDelete = [];

  for (const config of allConfigs) {
    const key = `${config.role.toLowerCase()}|${config.notification_type}`;
    if (seen.has(key)) {
      idsToDelete.push(config.id);
    } else {
      seen.add(key);
    }
  }

  if (idsToDelete.length > 0) {
    console.log(`Eliminando ${idsToDelete.length} registros duplicados...`);
    await prisma.notification_configs.deleteMany({
      where: { id: { in: idsToDelete } }
    });
  }

  // 3. Asegurar que los roles estén en minúsculas para consistencia
  console.log('Normalizando nombres de roles a minúsculas...');
  const finalConfigs = await prisma.notification_configs.findMany();
  for (const config of finalConfigs) {
    if (config.role !== config.role.toLowerCase()) {
      await prisma.notification_configs.update({
        where: { id: config.id },
        data: { role: config.role.toLowerCase() }
      });
    }
  }

  console.log('--- LIMPIEZA COMPLETADA ---');
  await prisma.$disconnect();
}

cleanNotificationConfigs().catch(err => {
  console.error(err);
  process.exit(1);
});
