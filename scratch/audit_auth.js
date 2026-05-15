const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function auditAuth() {
  try {
    const roles = await prisma.users.groupBy({ by: ['role'], _count: { id: true } });
    console.log('--- RECUENTO DE USUARIOS POR ROL ---');
    console.table(roles.map(r => ({ Rol: r.role, Cantidad: r._count.id })));

    console.log('\n--- PERMISOS CONFIGURADOS EN DB ---');
    const rolePermissions = await prisma.role_permissions.findMany({
      include: {
        // Como Prisma ya conoce la relación por el db pull
        // pero queremos ser explícitos:
      }
    });
    
    // Consultar permisos directamente
    const perms = await prisma.permissions.findMany();
    const roleMap = {};
    rolePermissions.forEach(rp => {
      const p = perms.find(perm => perm.id === rp.permission_id);
      if (!roleMap[rp.role]) roleMap[rp.role] = [];
      if (p) roleMap[rp.role].push(p.code);
    });

    console.log('Mapeo de Roles vs Permisos:');
    console.log(JSON.stringify(roleMap, null, 2));

  } catch (err) {
    console.error('Error en auditoría:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

auditAuth();
