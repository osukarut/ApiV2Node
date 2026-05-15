import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function check() {
    const perms = await prisma.permissions.findMany();
    console.log(JSON.stringify(perms, null, 2));
}

check().catch(console.error).finally(() => prisma.$disconnect());
