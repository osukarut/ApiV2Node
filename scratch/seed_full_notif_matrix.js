const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function seedNotificationConfigs() {
  console.log('--- INICIANDO SINCRONIZACIÓN MAESTRA DE NOTIFICACIONES ---');

  const roles = ['admin', 'webmaster', 'empleado', 'repartidor', 'cliente'];
  const types = [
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
    'Carga Masiva de Productos'
  ];

  for (const role of roles) {
    for (const type of types) {
      // Intentar encontrar. Si no existe, crear habilitado por defecto.
      const existing = await prisma.notification_configs.findFirst({
        where: { role, notification_type: type }
      });

      if (!existing) {
        // Lógica de habilitación inteligente por defecto:
        // Por ejemplo, cliente solo recibe lo que le compete a su pedido
        let enabled = true;
        if (role === 'cliente' && ['Carga Masiva de Productos', 'Stock Bajo', 'Nueva Categoría', 'Nueva Venta Online'].includes(type)) {
          enabled = false;
        }
        if (role === 'repartidor' && ['Pago Aprobado', 'Venta Cancelada', 'Carga Masiva de Productos', 'Stock Bajo'].includes(type)) {
          enabled = false;
        }

        await prisma.notification_configs.create({
          data: {
            role,
            notification_type: type,
            is_enabled: enabled
          }
        });
        console.log(`[SEED] Creada config: ${role} | ${type} (${enabled ? 'ON' : 'OFF'})`);
      }
    }
  }

  console.log('--- SINCRONIZACIÓN MAESTRA COMPLETADA ---');
  await prisma.$disconnect();
}

seedNotificationConfigs();
