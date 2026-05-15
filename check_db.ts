import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    const config = await prisma.site_config.findFirst();
    const media = await prisma.media.findMany();
    console.log("SITE CONFIG:", config);
    console.log("MEDIA COUNT:", media.length);
    console.log("MEDIA SAMPLE:", media.slice(0, 5));
}
main().finally(() => prisma.$disconnect());
