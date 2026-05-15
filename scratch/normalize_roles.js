const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function normalizeRoles() {
  console.log('--- INICIANDO NORMALIZACIÓN DE ROLES ---');
  try {
    // 1. Unificar Clientes
    const customers = await prisma.users.updateMany({
      where: { role: { in: ['customer', 'user'] } },
      data: { role: 'cliente' }
    });
    console.log(`- Usuarios migrados a 'cliente': ${customers.count}`);

    // 2. Unificar Empleados
    const employees = await prisma.users.updateMany({
      where: { role: { in: ['employee'] } },
      data: { role: 'empleado' }
    });
    console.log(`- Usuarios migrados a 'empleado': ${employees.count}`);

    console.log('\n✅ ROLES NORMALIZADOS CORRECTAMENTE');
  } catch (err) {
    console.error('❌ ERROR EN NORMALIZACIÓN:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

normalizeRoles();
