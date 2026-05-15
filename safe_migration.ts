import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
    console.log("🚀 Iniciando migración de datos segura...");

    // 1. Crear roles básicos si no existen
    const defaultRoles = [
        { name: 'webmaster', display_name: 'Webmaster Supremo', description: 'Acceso total al sistema' },
        { name: 'admin', display_name: 'Administrador', description: 'Gestión administrativa completa' },
        { name: 'cliente', display_name: 'Cliente', description: 'Usuario final de la tienda' },
        { name: 'repartidor', display_name: 'Repartidor', description: 'Gestión logística y entregas' },
        { name: 'marketing', display_name: 'Marketing', description: 'Gestión de contenidos y cupones' },
        { name: 'empleado', display_name: 'Empleado', description: 'Gestión operativa básica' }
    ];

    for (const roleData of defaultRoles) {
        await prisma.roles.upsert({
            where: { name: roleData.name },
            update: {},
            create: roleData
        });
    }

    // 2. Mapear usuarios existentes (role string -> role_id)
    const usersWithOldRoles = await prisma.$queryRaw`SELECT id, role FROM users WHERE role_id IS NULL AND role IS NOT NULL`;
    
    if (Array.isArray(usersWithOldRoles)) {
        for (const u of usersWithOldRoles) {
            const roleRecord = await prisma.roles.findUnique({ where: { name: u.role } });
            if (roleRecord) {
                await prisma.users.update({
                    where: { id: u.id },
                    data: { role_id: roleRecord.id }
                });
                console.log(`âœ… Usuario ${u.id} vinculado al rol ${roleRecord.name}`);
            }
        }
    }

    // 4. Mapear permisos existentes (role string -> role_id)
    const permsWithOldRoles = await prisma.$queryRaw`SELECT id, role FROM role_permissions WHERE role_id IS NULL AND role IS NOT NULL`;
    if (Array.isArray(permsWithOldRoles)) {
        for (const p of permsWithOldRoles) {
            const roleRecord = await prisma.roles.findUnique({ where: { name: p.role } });
            if (roleRecord) {
                await prisma.role_permissions.update({
                    where: { id: p.id },
                    data: { role_id: roleRecord.id }
                });
                console.log(`âœ… Permiso ${p.id} vinculado al rol ${roleRecord.name}`);
            }
        }
    }

    // 5. Crear zona nacional por defecto si no existe
    const nationalZone = await prisma.shipping_zones.findFirst({ where: { name: { contains: 'Nacional' } } });
    if (!nationalZone) {
        await prisma.shipping_zones.create({
            data: {
                name: 'Tarifa Nacional Estándar',
                description: 'Costo base para envíos fuera de zonas locales',
                standard_rate: 150,
                is_active: true
            }
        });
        console.log("✅ Zona Nacional creada (Tarifa $150)");
    }

    console.log("🏁 Migración terminada con éxito. Los datos están a salvo.");
}

main()
    .catch((e) => {
        console.error("❌ Error en migración:", e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
