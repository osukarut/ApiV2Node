import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';

// Extender el tipo de Request para incluir 'user'
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        email: string;
        role: string;
        role_id: number;
        full_name: string | null;
      };
    }
  }
}

// ─── Middleware: Verificar Token JWT ─────────────────────────
export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ detail: 'Token no proporcionado' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as any;
    const user = await prisma.users.findUnique({ 
      where: { email: payload.sub },
      include: { role_rel: true }
    });
    
    if (!user || !user.is_active || !user.role_id) {
      return res.status(401).json({ detail: 'Usuario no autorizado o sin rol asignado' });
    }
    
    req.user = { 
      id: user.id, 
      email: user.email, 
      role: user.role_rel?.name || user.role, 
      role_id: user.role_id,
      full_name: user.full_name 
    };
    next();
  } catch (err) {
    return res.status(401).json({ detail: 'Token inválido o expirado' });
  }
};

// ─── Middleware: Verificar Rol ────────────────────────────────
export const requireRole = (...roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      console.warn(`[AUTH] requireRole: Rol ${req.user?.role} no permitido. Esperado: ${roles.join(',')}`);
      return res.status(403).json({ detail: 'No tienes permisos para realizar esta acción (Rol insuficiente)' });
    }
    next();
  };
};

// ─── Middleware: Verificar Permiso Específicamente ─────────────
export const requirePermission = (code: string) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ detail: 'Autenticación requerida' });
    
    // Webmaster bypass
    if (req.user.role === 'webmaster') return next();

    // Buscar en la tabla de permisos del rol mediante relaciÃ³n
    const rolePerm = await prisma.role_permissions.findFirst({
      where: {
        role_id: req.user.role_id,
        permission: { code }
      }
    });

    if (!rolePerm) {
      console.warn(`[AUTH] requirePermission: Usuario ${req.user.email} con rol_id ${req.user.role_id} no tiene permiso: ${code}`);
      return res.status(403).json({ detail: `No tienes el permiso requerido: ${code}` });
    }
    
    next();
  };
};
