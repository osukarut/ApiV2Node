import { PrismaClient } from '@prisma/client';

const p = new PrismaClient();

async function main() {
    try {
        console.log('--- CREANDO TABLA ROLES ---');
        await p.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS roles (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(50) UNIQUE NOT NULL,
                display_name VARCHAR(100) NOT NULL,
                description TEXT,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) engine=InnoDB
        `);
        console.log('✅ Tabla roles lista.');

        const roles = [
            { name: 'webmaster', display_name: 'Webmaster', description: 'Control Total Absoluto. Gestión de infraestructura y seguridad.' },
            { name: 'admin', display_name: 'Administrador', description: 'Gestión total de la tienda, productos, pedidos e inventario.' },
            { name: 'empleado', display_name: 'Empleado', description: 'Gestión de pedidos y atención a clientes.' },
            { name: 'repartidor', display_name: 'Repartidor', description: 'Logística y visualización de rutas de entrega.' },
            { name: 'cliente', display_name: 'Cliente', description: 'Acceso a la tienda y perfil personal.' }
        ];

        for (const r of roles) {
            await (p as any).roles.upsert({
                where: { name: r.name },
                update: { display_name: r.display_name, description: r.description },
                create: r
            });
        }
        console.log('✅ Roles inicializados con éxito.');

    } catch (err: any) {
        console.error('❌ Error:', err.message);
    } finally {
        await p.$disconnect();
    }
}

main();
