const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function syncDynamicNotifications() {
  console.log('--- ACTUALIZANDO MATRIZ DE AUDITORÍA DINÁMICA ---');

  const existingRolesRec = await prisma.users.groupBy({ by: ['role'] });
  const rolesInUsers = existingRolesRec.map(r => r.role.toLowerCase());
  const rolesFromTableRec = await prisma.roles.findMany({ select: { name: true } });
  const rolesInTable = rolesFromTableRec.map(r => r.name.toLowerCase());
  const allRoles = [...new Set([...rolesInUsers, ...rolesInTable])].filter(Boolean);

  // LISTA COMPLETA INCLUYENDO AUDITORÍA
  const masterTypes = [
    'Orden Creada',
    'Pago Aprobado',
    'Nueva Venta Online',
    'Venta en Tienda',
    'Envío en Ruta',
    'Listo para Pick-up',
    'Entrega Final',
    'Incidencia Logística',
    'Venta Cancelada',
    'Stock Bajo',
    'Producto Agregado',
    'Nueva Categoría',
    'Carga Masiva de Productos',
    'Seguridad de Pagos',    // NUEVO
    'Cambio de Banner',      // NUEVO
    'Ajuste de SMTP',        // NUEVO
    'Promoción de Rol',      // NUEVO
    'Cambio de Diseño'       // NUEVO
  ];

  let createdCount = 0;
  for (const role of allRoles) {
    for (const type of masterTypes) {
      const existing = await prisma.notification_configs.findFirst({
        where: { role, notification_type: type }
      });

      if (!existing) {
        // Habilitación inteligente: Default OFF para roles bajos en auditoría
        let shouldEnable = true;
        const lowPrioRoles = ['marketing', 'repartidor', 'cliente'];
        const auditTypes = ['Seguridad de Pagos', 'Ajuste de SMTP', 'Promoción de Rol', 'Cambio de Banner', 'Cambio de Diseño'];
        
        if (lowPrioRoles.includes(role) && auditTypes.includes(type)) {
          shouldEnable = false;
        }

        await prisma.notification_configs.create({
          data: {
            role,
            notification_type: type,
            is_enabled: shouldEnable
          }
        });
        createdCount++;
      }
    }
  }

  console.log(`Sincronización finalizada. Se crearon ${createdCount} configuraciones de auditoría.`);
  await prisma.$disconnect();
}

syncDynamicNotifications();
