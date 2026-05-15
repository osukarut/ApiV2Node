const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function debugNotifConfigs() {
  console.log('--- DIAGNÓSTICO DE CONFIGURACIÓN DE NOTIFICACIONES ---');
  
  const configs = await prisma.notification_configs.findMany();
  
  console.log(`Total de registros: ${configs.length}`);
  
  const roles = [...new Set(configs.map(c => c.role))];
  console.log('Roles encontrados (literales):', roles);

  const stats = {};
  configs.forEach(c => {
    const key = `${c.role} | ${c.notification_type}`;
    stats[key] = (stats[key] || 0) + 1;
  });

  const duplicates = Object.entries(stats).filter(([k, v]) => v > 1);
  if (duplicates.length > 0) {
    console.log('--- DUPLICADOS DETECTADOS (Rol | Tipo) ---');
    duplicates.forEach(([k, v]) => console.log(`${k}: ${v} veces`));
  } else {
    console.log('No se encontraron duplicados exactos.');
  }

  await prisma.$disconnect();
}

debugNotifConfigs();
