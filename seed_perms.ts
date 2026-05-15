import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function seed() {
    const newPerms = [
        {
            name: "Ver Cupones",
            code: "coupons:view",
            module: "marketing",
            description: "Ver lista de cupones"
        },
        {
            name: "Gestionar Cupones",
            code: "coupons:manage",
            module: "marketing",
            description: "Crear, editar y eliminar cupones de descuento"
        }
    ];

    for (const p of newPerms) {
        const exists = await prisma.permissions.findUnique({ where: { code: p.code } });
        if (!exists) {
            const created = await prisma.permissions.create({ data: p });
            console.log("Creado:", created);

            // Assign to webmaster and admin
            const roles = await prisma.roles.findMany({ where: { name: { in: ['webmaster', 'admin'] } } });
            for (const role of roles) {
                await prisma.role_permissions.create({
                    data: {
                        role: role.name,
                        permission_id: created.id
                    }
                });
            }
        } else {
            console.log("Ya existe:", exists);
        }
    }
}

seed().catch(console.error).finally(() => prisma.$disconnect());
