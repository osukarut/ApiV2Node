import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function checkZones() {
    try {
        const zones = await prisma.shipping_zones.findMany({
            where: { is_active: true }
        });
        console.log('--- ZONAS DE ENVÍO ACTIVAS ---');
        console.dir(zones, { depth: null });
    } catch (error) {
        console.error('Error:', error);
    } finally {
        await prisma.$disconnect();
    }
}

checkZones();
