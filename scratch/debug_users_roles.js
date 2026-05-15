const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function check() {
  const users = await prisma.users.findMany();
  console.log('--- USUARIOS EN DB ---');
  users.forEach(u => console.log(`ID: ${u.id}, Email: ${u.email}, Role: ${u.role}, Active: ${u.is_active}`));

  const roles = await prisma.roles.findMany();
  console.log('\n--- ROLES EN DB ---');
  roles.forEach(r => console.log(`ID: ${r.id}, Name: ${r.name}, Active: ${r.is_active}`));

  const configs = await prisma.notification_configs.findMany({
    where: { role: 'Marketing' }
  });
  console.log('\n--- CONFIGS PARA MARKETING ---');
  console.log(`Encontradas: ${configs.length}`);
}

check().catch(console.error).finally(() => prisma.$disconnect());
