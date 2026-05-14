import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 Iniciando Semilla Unificada de Sistema (Génesis Biosäni)...');

  // ─────────────────────────────────────────────────────────────
  // 1. ROLES
  // ─────────────────────────────────────────────────────────────
  const rolesData = [
    { name: 'webmaster',  display_name: 'Webmaster',        description: 'Control total del sistema', is_active: true },
    { name: 'admin',      display_name: 'Administrador',    description: 'Gestión operativa completa', is_active: true },
    { name: 'cliente',    display_name: 'Cliente',          description: 'Usuario de tienda',          is_active: true },
    { name: 'empleado',   display_name: 'Empleado',         description: 'Personal de operaciones',   is_active: true },
    { name: 'repartidor', display_name: 'Repartidor',       description: 'Personal de entregas',      is_active: true },
  ];

  for (const r of rolesData) {
    await prisma.roles.upsert({
      where: { name: r.name },
      update: { display_name: r.display_name, description: r.description, is_active: r.is_active },
      create: r,
    });
  }
  console.log('✅ Roles base creados/actualizados.');

  const allRoles = await prisma.roles.findMany();
  const webmasterRole = allRoles.find(r => r.name === 'webmaster')!;
  const adminRole     = allRoles.find(r => r.name === 'admin')!;
  const empleadoRole  = allRoles.find(r => r.name === 'empleado')!;

  // ─────────────────────────────────────────────────────────────
  // 2. PERMISOS DEL SISTEMA
  // ─────────────────────────────────────────────────────────────
  const permissionsData = [
    { code: 'config:home',     name: 'Diseño Home',    module: 'Configuracion', description: 'Editar diseño de la página de inicio' },
    { code: 'config:site',     name: 'Config Sitio',   module: 'Configuracion', description: 'Editar configuración general del sitio' },
    { code: 'config:smtp',     name: 'SMTP',           module: 'Configuracion', description: 'Configurar servidor de correos' },
    { code: 'config:payments', name: 'Pagos',          module: 'Configuracion', description: 'Configurar métodos de pago' },
    { code: 'config:banners',  name: 'Banners',        module: 'Configuracion', description: 'Gestionar carrusel y banners' },
    { code: 'config:widgets',  name: 'Widgets',        module: 'Configuracion', description: 'Gestionar widgets del sitio' },
    { code: 'config:theme',    name: 'Tema Visual',    module: 'Configuracion', description: 'Cambiar tema y colores del sitio' },
    { code: 'media:manage',    name: 'Media',          module: 'Multimedia',    description: 'Subir y borrar archivos multimedia' },
    { code: 'permissions:manage', name: 'Permisos',   module: 'Seguridad',     description: 'Gestionar roles y permisos' },
    { code: 'users:view',      name: 'Ver Usuarios',   module: 'Usuarios',      description: 'Ver el listado de usuarios' },
    { code: 'users:manage',    name: 'Gest. Usuarios', module: 'Usuarios',      description: 'Crear, editar y desactivar usuarios' },
    { code: 'products:view',   name: 'Ver Productos',  module: 'Productos',     description: 'Ver catálogo e inventario' },
    { code: 'products:create', name: 'Crear Producto', module: 'Productos',     description: 'Agregar nuevos productos' },
    { code: 'products:edit',   name: 'Editar Producto',module: 'Productos',     description: 'Editar y desactivar productos' },
    { code: 'bulk_upload:execute', name: 'Carga Masiva', module: 'Productos',  description: 'Importar productos por Excel' },
    { code: 'categories:manage', name: 'Categorías',  module: 'Productos',     description: 'Crear, editar y eliminar categorías' },
    { code: 'orders:view',     name: 'Ver Pedidos',    module: 'Pedidos',       description: 'Ver listado de pedidos y ventas' },
    { code: 'orders:manage',   name: 'Gest. Pedidos',  module: 'Pedidos',       description: 'Aprobar, cancelar y actualizar pedidos' },
    { code: 'shipping:view',   name: 'Ver Envíos',     module: 'Logistica',     description: 'Ver panel de logística y envíos' },
    { code: 'shipping:manage', name: 'Gest. Envíos',   module: 'Logistica',     description: 'Actualizar estatus de envíos' },
    { code: 'email_templates:manage', name: 'Plantillas Email', module: 'Email', description: 'Editar plantillas de correo transaccional' },
    { code: 'reviews:view',    name: 'Ver Reseñas',    module: 'Tienda',        description: 'Ver reseñas de productos' },
    { code: 'reviews:manage',  name: 'Gest. Reseñas',  module: 'Tienda',        description: 'Moderar y eliminar reseñas' },
    { code: 'coupons:view',    name: 'Ver Cupones',    module: 'Marketing',     description: 'Ver listado de cupones' },
    { code: 'coupons:manage',  name: 'Gest. Cupones',  module: 'Marketing',     description: 'Crear, editar y desactivar cupones' },
    { code: 'crm:manage',      name: 'CRM',            module: 'Marketing',     description: 'Gestionar motor CRM y retención' },
    { code: 'notifications:manage', name: 'Notificaciones', module: 'Sistema', description: 'Configurar notificaciones del sistema' },
    { code: 'stats:view',      name: 'Ver Estadísticas', module: 'Reportes',     description: 'Ver métricas y estadísticas del sitio' },
  ];

  for (const p of permissionsData) {
    await prisma.permissions.upsert({
      where: { code: p.code },
      update: { name: p.name, module: p.module, description: p.description },
      create: p,
    });
  }
  console.log('✅ Permisos base creados/actualizados.');

  const allPerms = await prisma.permissions.findMany();

  // Asignar a Webmaster (Todos)
  for (const p of allPerms) {
    await prisma.role_permissions.upsert({
      where: { role_id_permission_id: { role_id: webmasterRole.id, permission_id: p.id } },
      update: {},
      create: { role_id: webmasterRole.id, permission_id: p.id },
    });
  }

  console.log('✅ Permisos asignados a Webmaster.');

  // ─────────────────────────────────────────────────────────────
  // 3. USUARIO WEBMASTER INICIAL
  // ─────────────────────────────────────────────────────────────
  const hashedPassword = await bcrypt.hash('#Bio#sani#2026', 10);
  await prisma.users.upsert({
    where: { email: 'arturo.biosani@gmail.com' },
    update: {
      role: webmasterRole.name,
      role_id: webmasterRole.id,
      hashed_password: hashedPassword,
      is_verified: true,
      is_active: true,
    },
    create: {
      email: 'arturo.biosani@gmail.com',
      hashed_password: hashedPassword,
      full_name: 'Arturo Webmaster',
      role: webmasterRole.name,
      role_id: webmasterRole.id,
      is_active: true,
      is_verified: true,
    },
  });
  console.log('✅ Usuario Webmaster creado/actualizados.');

  // ─────────────────────────────────────────────────────────────
  // 4. CONFIGURACIÓN INICIAL DEL SITIO
  // ─────────────────────────────────────────────────────────────
  await prisma.site_config.upsert({
    where: { id: 1 },
    update: { site_name: 'Biosäni' },
    create: {
      id: 1,
      site_name: 'Biosäni',
      show_features: true,
      show_specialties: true,
    },
  });

  // ─────────────────────────────────────────────────────────────
  // 5. ZONAS DE ENVÍO (CDMX y Edomex)
  // ─────────────────────────────────────────────────────────────
  const zones = [
    { name: "CDMX (Toda la ciudad)", cp_start: "01000", cp_end: "16999", min_amount_free: 2500.0, standard_rate: 150.0, is_active: true },
    { name: "Edomex - Nezahualcóyotl", cp_start: "57000", cp_end: "57999", min_amount_free: 4000.0, standard_rate: 150.0, is_active: true },
    { name: "Edomex - Tlalnepantla", cp_start: "54000", cp_end: "54199", min_amount_free: 4000.0, standard_rate: 150.0, is_active: true },
    { name: "Edomex - Ecatepec (Cd Azteca / Las Américas)", cp_start: "55070", cp_end: "55129", min_amount_free: 4000.0, standard_rate: 150.0, is_active: true },
    { name: "Edomex - Valle de Aragón / Plazas de Aragón", postal_codes: "57100,57101,57102,57103,57104,57105,57106,57107,57108,57109,57120,57125", min_amount_free: 4000.0, standard_rate: 150.0, is_active: true }
  ];

  for (const z of zones) {
    await prisma.shipping_zones.create({ data: z });
  }
  console.log('✅ Zonas de envío sembradas.');

  // ─────────────────────────────────────────────────────────────
  // 6. CONFIGURACIONES DE NOTIFICACIÓN
  // ─────────────────────────────────────────────────────────────
  const notifTypes = [
    "Orden Creada", "Nueva Venta Online", "Venta en Tienda", "Actualización de Envío",
    "Entrada de Inventario", "Producto Agregado", "Producto Actualizado", "Nueva Categoría",
    "Carga Masiva de Productos", "Stock Bajo", "Cambio de Rol", "Nueva Reseña", "Nueva Calificación"
  ];
  const defaults: Record<string, string[]> = {
    "cliente": ["Orden Creada", "Actualización de Envío", "Cambio de Rol"],
    "repartidor": ["Nueva Venta Online", "Actualización de Envío", "Orden Creada"],
    "empleado": ["Producto Agregado", "Producto Actualizado", "Entrada de Inventario", "Nueva Categoría", "Stock Bajo"],
    "admin": notifTypes,
    "webmaster": notifTypes
  };

  for (const role of Object.keys(defaults)) {
    for (const type of notifTypes) {
      const isEnabled = defaults[role].includes(type);
      await (prisma as any).notification_configs.create({
        data: { role, notification_type: type, is_enabled: isEnabled }
      });
    }
  }
  console.log('✅ Configuraciones de notificación sembradas.');

  // ─────────────────────────────────────────────────────────────
  // 7. CREDENCIALES DE CORREO (ZeptoMail)
  // ─────────────────────────────────────────────────────────────
  await prisma.email_credentials.create({
    data: {
      provider_name: 'zeptomail',
      smtp_server: 'smtp.zeptomail.com',
      smtp_port: 587,
      smtp_username: 'emailapikey',
      smtp_password: 'wSsVR61//xb3WKp5lTKrI7hskFxVDwvzEkh4jlry4nP0TPzG8cc7k0ybAg/ySKRORW9uEGNB9rt7yhsChDsIhtotwlEDACiF9mqRe1U4J3x17qnvhDzKX2VVlhaNLo4LxAtpnWJoFcEr+g==',
      sender_name: 'BioSäni',
      sender_email: 'no-reply@tiendaenlineabiosani.com',
      is_active: true,
      is_sandbox: false
    }
  });
  console.log('✅ Credenciales de ZeptoMail sembradas.');

  // ─────────────────────────────────────────────────────────────
  // 8. CREDENCIALES DE PAGO (Mercado Pago)
  // ─────────────────────────────────────────────────────────────
  await prisma.payment_config.create({
    data: {
      provider: 'mercadopago',
      access_token: 'TEST-2482c9a4-b86a-49f4-8170-e1db13c60478',
      is_sandbox: true,
      is_active: true
    }
  });
  console.log('✅ Credenciales de Mercado Pago sembradas.');

  console.log('\n✨ Semilla Unificada completada con éxito.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
