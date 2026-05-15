const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function fix() {
  const notifTypes = [
    "Orden Creada", "Nueva Venta Online", "Venta en Tienda", "Actualización de Envío",
    "Entrada de Inventario", "Producto Agregado", "Producto Actualizado", "Nueva Categoría",
    "Carga Masiva de Productos", "Stock Bajo", "Cambio de Rol", "Nueva Reseña", "Nueva Calificación"
  ];

  // Identificar si existe el rol (sin importar mayúsculas) en la DB
  const roles = await prisma.roles.findMany();
  const marketingRole = roles.find(r => r.name.toLowerCase() === 'marketing');

  if (!marketingRole) {
    console.error('El rol "marketing" no existe en la base de datos.');
    return;
  }

  const roleName = marketingRole.name;
  console.log(`Sincronizando configuraciones para el rol: ${roleName}`);

  const existing = await prisma.notification_configs.findMany({
    where: { role: roleName }
  });

  if (existing.length === 0) {
    const data = notifTypes.map(t => ({
      role: roleName,
      notification_type: t,
      is_enabled: true
    }));
    await prisma.notification_configs.createMany({ data });
    console.log(`✅ ${data.length} configuraciones creadas para el rol ${roleName}.`);
  } else {
    console.log(`ℹ️ El rol ${roleName} ya tenía ${existing.length} configuraciones.`);
  }
}

fix().catch(console.error).finally(() => prisma.$disconnect());
