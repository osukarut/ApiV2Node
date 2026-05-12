import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requirePermission } from '../middleware/auth';

export const rolesRouter = Router();

// --- GET /api/v1/roles (Listar Roles con Jerarquía) ---
rolesRouter.get('/', authenticate, async (req: Request, res: Response) => {
  try {
    const isAdmin = req.user!.role === 'admin';
    const isWebmaster = req.user!.role === 'webmaster';

    const roles = await prisma.roles.findMany({
      where: {
        // Si es admin, no puede ver el rol webmaster
        NOT: (isAdmin && !isWebmaster) ? { name: 'webmaster' } : undefined
      },
      orderBy: { id: 'asc' }
    });

    return res.json(roles);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});

// --- GET /api/v1/roles/permissions/all (Listar Todos los Permisos Disponibles) ---
rolesRouter.get('/permissions/all', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  const perms = await prisma.permissions.findMany();
  return res.json(perms);
});

// --- GET /api/v1/roles/:id/permissions (Listar Permisos de un Rol EspecÃfico) ---
rolesRouter.get('/:id/permissions', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  const roleId = Number(req.params.id);
  const rolePerms = await prisma.role_permissions.findMany({
    where: { role_id: roleId },
    include: { permission: true },
  });
  return res.json({ role_id: roleId, permissions: rolePerms.map((rp: any) => rp.permission.code) });
});

// --- POST /api/v1/roles/:id/permissions (Guardar Permisos de un Rol) ---
rolesRouter.post('/:id/permissions', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  const { permissions } = req.body; // array de codes
  const roleId = Number(req.params.id);

  // Eliminar permisos actuales del rol
  await prisma.role_permissions.deleteMany({ where: { role_id: roleId } });

  // Agregar los nuevos
  for (const code of permissions) {
    const perm = await prisma.permissions.findUnique({ where: { code } });
    if (perm) {
      await prisma.role_permissions.create({ data: { role_id: roleId, permission_id: perm.id } });
    }
  }

  return res.json({ message: `Permisos actualizados para el rol ID: ${roleId}` });
});

// --- POST /api/v1/roles (Crear Nuevo Rol) ---
rolesRouter.post('/', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  try {
    const { name, display_name, description } = req.body;
    
    if (name.toLowerCase().includes('webmaster') && req.user!.role !== 'webmaster') {
      return res.status(403).json({ detail: 'No tienes permiso para crear roles de tipo webmaster' });
    }

    const newRole = await prisma.roles.create({
      data: {
        name: name.toLowerCase().replace(/\s+/g, '_'),
        display_name,
        description,
        is_active: true
      }
    });

    return res.status(201).json(newRole);
  } catch (error: any) {
    return res.status(400).json({ detail: 'El nombre del rol ya existe o es inválido' });
  }
});

// --- PUT /api/v1/roles/:id (Editar Metadata de un Rol) ---
rolesRouter.put('/:id', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  try {
    const { display_name, description, is_active } = req.body;
    const roleId = Number(req.params.id);

    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) return res.status(404).json({ detail: 'Rol no encontrado' });

    if (role.name === 'webmaster' && req.user!.role !== 'webmaster') {
      return res.status(403).json({ detail: 'No tienes permisos para modificar el rol supremo' });
    }

    const updated = await prisma.roles.update({
      where: { id: roleId },
      data: { display_name, description, is_active }
    });

    return res.json(updated);
  } catch (error: any) {
    return res.status(400).json({ detail: error.message });
  }
});

// --- DELETE /api/v1/roles/:id (Soft Delete) ---
rolesRouter.delete('/:id', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  try {
    const roleId = Number(req.params.id);
    const role = await prisma.roles.findUnique({ where: { id: roleId } });

    if (!role) return res.status(404).json({ detail: 'Rol no encontrado' });

    if (['webmaster', 'admin', 'cliente'].includes(role.name) && req.user!.role !== 'webmaster') {
      return res.status(403).json({ detail: 'Este rol es vital para el sistema y no puede ser desactivado' });
    }

    await prisma.roles.update({
      where: { id: roleId },
      data: { is_active: false }
    });

    return res.json({ message: 'Rol desactivado correctamente' });
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});
