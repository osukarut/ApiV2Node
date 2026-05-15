const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function auditPermissions() {
  console.log('--- AUDITORÍA DE MATRIZ DE PERMISOS ---');
  
  const matrix = await prisma.role_permissions.findMany({
    include: { permission: true }
  });

  const roles = {};
  matrix.forEach(rp => {
    const roleName = rp.role.toLowerCase();
    if (!roles[roleName]) roles[roleName] = [];
    roles[roleName].push(rp.permission.code);
  });

  console.log(JSON.stringify(roles, null, 2));
  
  console.log('\n--- ANÁLISIS DE ROLES EN TABLA USERS ---');
  const userRoles = await prisma.users.groupBy({
    by: ['role'],
    _count: { _all: true }
  });
  console.log(userRoles);

  await prisma.$disconnect();
}

auditPermissions();
