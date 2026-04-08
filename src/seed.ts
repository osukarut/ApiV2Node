import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 Iniciando Semilla de Sistema (Biosani V2)...');

  // 1. Permisos del Sistema
  const permissionsData = [
    { code: 'config:home', name: 'Diseño Home', module: 'Configuracion', description: 'Editar diseño de la página de inicio' },
    { code: 'config:smtp', name: 'SMTP', module: 'Configuracion', description: 'Configurar servidor de correos' },
    { code: 'config:payments', name: 'Pagos', module: 'Configuracion', description: 'Configurar métodos de pago' },
    { code: 'media:manage', name: 'Media', module: 'Multimedia', description: 'Subir y borrar archivos multimedia' },
    { code: 'permissions:manage', name: 'Permisos', module: 'Seguridad', description: 'Gestionar roles y permisos' },
    { code: 'inventory:manage', name: 'Inventario', module: 'Productos', description: 'Gestionar productos y stock' },
    { code: 'sales:manage', name: 'Ventas', module: 'Pedidos', description: 'Gestionar pedidos y ventas' },
  ];

  for (const p of permissionsData) {
    await prisma.permissions.upsert({
      where: { code: p.code },
      update: { 
        name: p.name,
        module: p.module,
        description: p.description 
      },
      create: p
    });
  }
  console.log('✅ Permisos base creados.');

  // 2. Asignación de Permisos al Rol Webmaster
  const allPerms = await prisma.permissions.findMany();
  for (const p of allPerms) {
    await prisma.role_permissions.upsert({
      where: { 
        role_permission_id: { // Prisma genera este nombre para el unique @@unique([role, permission_id])
            role: 'webmaster',
            permission_id: p.id
        } 
      },
      update: {},
      create: { 
        role: 'webmaster', 
        permission_id: p.id 
      }
    });
  }
  console.log('✅ Permisos asignados al rol Webmaster.');

  // 3. Usuario Webmaster Inicial
  const hashedPassword = await bcrypt.hash('#Bio#sani#2026', 10);
  await prisma.users.upsert({
    where: { email: 'arturo.biosani@gmail.com' },
    update: { 
        role: 'webmaster',
        hashed_password: hashedPassword
    },
    create: {
      email: 'arturo.biosani@gmail.com',
      hashed_password: hashedPassword,
      full_name: 'Arturo Webmaster',
      role: 'webmaster',
      is_active: true
    }
  });
  console.log('✅ Usuario Webmaster creado/actualizado.');

  // 4. Configuración Inicial del Sitio
  await prisma.site_config.upsert({
    where: { id: 1 },
    update: {
        site_name: 'Biosäni'
    },
    create: {
        id: 1,
        site_name: 'Biosäni',
        show_features: true,
        show_specialties: true
    }
  });
  
  console.log('✨ Semilla completada con éxito.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
