import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';

export const notificationsRouter = Router();

// ─── GET /api/v1/notifications/configs ──────────────────────
notificationsRouter.get('/configs', authenticate, requirePermission('notifications:manage'), async (req: Request, res: Response) => {
  try {
    // 1. Obtener Roles Reales y tipos actuales
    const allRoles = await prisma.roles.findMany({ where: { is_active: true } });
    const currentConfigs = await (prisma as any).notification_configs.findMany();
    
    const notifTypes = [
        // ─ Ventas y Pedidos ──────────────────────────────────────
        "Orden Creada", "Nueva Venta Online", "Venta en Tienda",
        "Actualización de Envío", "Pedido Cancelado", "Pago Aprobado",
        // ─ Inventario y Productos ─────────────────────────────
        "Entrada de Inventario", "Producto Agregado", "Producto Actualizado",
        "Nueva Categoría", "Carga Masiva de Productos", "Stock Bajo",
        // ─ Usuarios y Seguridad ──────────────────────────────
        "Cambio de Rol", "Promoción de Rol", "Audit", "Security",
        // ─ Reseñas ───────────────────────────────────────────
        "Nueva Reseña", "Nueva Calificación",
        // ─ Configuración del Sitio ─────────────────────────────
        "Cambio de Diseño", "Seguridad de Pagos", "Ajuste de SMTP", "Cambio de Banner",
    ];

    // 2. Identificar si faltan combinaciones (Role x Type)
    const missingData = [];
    const defaults: Record<string, string[]> = {
        "customer":    ["Orden Creada", "Actualización de Envío", "Cambio de Rol", "Pago Aprobado"],
        "repartidor":  ["Nueva Venta Online", "Actualización de Envío", "Orden Creada"],
        "empleado":    ["Producto Agregado", "Producto Actualizado", "Entrada de Inventario", "Nueva Categoría", "Stock Bajo", "Orden Creada"],
        "admin":       notifTypes,
        "webmaster":   notifTypes
    };

    for (const role of allRoles) {
        for (const type of notifTypes) {
            // Comparación insensible para evitar fallos por capitalización
            const exists = currentConfigs.find((c: any) => 
                c.role.toLowerCase() === role.name.toLowerCase() && 
                c.notification_type === type
            );
            
            if (!exists) {
                const isEnabledByDefault = (defaults[role.name.toLowerCase()] || []).includes(type);
                missingData.push({ 
                    role: role.name, 
                    notification_type: type, 
                    is_enabled: isEnabledByDefault 
                });
            }
        }
    }

    // 3. Insertar faltantes si existen
    if (missingData.length > 0) {
        await (prisma as any).notification_configs.createMany({ data: missingData });
    }

    // 4. Devolver todo actualizado
    const finalConfigs = await (prisma as any).notification_configs.findMany({
        orderBy: [{ role: 'asc' }, { notification_type: 'asc' }]
    });

    return res.json(finalConfigs);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});

// ─── PUT /api/v1/notifications/configs/:id ──────────────────
notificationsRouter.put('/configs/:id', authenticate, requirePermission('notifications:manage'), async (req: Request, res: Response) => {
  const { is_enabled } = req.body;
  const updated = await (prisma as any).notification_configs.update({
    where: { id: Number(req.params.id) },
    data: { is_enabled }
  });
  return res.json(updated);
});

// ─── GET /api/v1/notifications/ ──────────────────────────────
notificationsRouter.get('/', authenticate, async (req: Request, res: Response) => {
  // Obtener tipos habilitados para el rol del usuario
  const enabledConfigs = await (prisma as any).notification_configs.findMany({
    where: { role: req.user!.role, is_enabled: true },
    select: { notification_type: true }
  });
  const enabledTypes = enabledConfigs.map((c: any) => c.notification_type);

  if (enabledTypes.length === 0) {
    // Si no hay tipos habilitados para este rol (por ejemplo, base de datos nueva),
    // devolvemos un array vacío en lugar de un error 403.
    return res.json([]);
  }

  const notifications = await prisma.notifications.findMany({
    where: {
      AND: [
        {
          OR: [
            { target_role: req.user!.role },
            { user_id: req.user!.id },
          ],
        },
        { type: { in: enabledTypes } } // Filtrar por tipos habilitados
      ]
    },
    orderBy: { created_at: 'desc' },
    take: 50,
  });
  return res.json(notifications);
});

// ─── PUT /api/v1/notifications/:id/read ──────────────────────
notificationsRouter.put('/:id/read', authenticate, async (req: Request, res: Response) => {
  const n = await prisma.notifications.update({
    where: { id: Number(req.params.id) },
    data: { is_read: true },
  });
  return res.json(n);
});

// ─── PUT /api/v1/notifications/mark-all-read ─────────────────
notificationsRouter.put('/mark-all-read', authenticate, async (req: Request, res: Response) => {
  await prisma.notifications.updateMany({
    where: {
      OR: [{ target_role: req.user!.role }, { user_id: req.user!.id }],
      is_read: false,
    },
    data: { is_read: true },
  });
  return res.json({ message: 'Todas las notificaciones marcadas como leídas' });
});

// Alias para compatibilidad con el front (con y sin slash)
notificationsRouter.put('/read-all', authenticate, async (req: Request, res: Response) => {
  await prisma.notifications.updateMany({
    where: {
      OR: [{ target_role: req.user!.role }, { user_id: req.user!.id }],
      is_read: false,
    },
    data: { is_read: true },
  });
  return res.json({ message: 'Todas las notificaciones marcadas como leídas' });
});

notificationsRouter.put('/read-all/', authenticate, async (req: Request, res: Response) => {
  await prisma.notifications.updateMany({
    where: {
      OR: [{ target_role: req.user!.role }, { user_id: req.user!.id }],
      is_read: false,
    },
    data: { is_read: true },
  });
  return res.json({ message: 'Todas las notificaciones marcadas como leídas' });
});

// ─── GET /api/v1/notifications/unread-count ──────────────────
notificationsRouter.get('/unread-count', authenticate, async (req: Request, res: Response) => {
  // Obtener tipos habilitados para el rol del usuario
  const enabledConfigs = await (prisma as any).notification_configs.findMany({
    where: { role: req.user!.role, is_enabled: true },
    select: { notification_type: true }
  });
  const enabledTypes = enabledConfigs.map((c: any) => c.notification_type);

  const count = await prisma.notifications.count({
    where: {
      AND: [
        {
          OR: [
            { target_role: req.user!.role },
            { user_id: req.user!.id }
          ],
        },
        { is_read: false },
        { type: { in: enabledTypes } } // Solo contar las visibles
      ]
    }
  });
  return res.json({ count, has_notifications: enabledTypes.length > 0 });
});

