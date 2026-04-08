import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import {
  sendWelcomeEmail,
  sendEmailVerification,
} from '../services/emailService';

export const authRouter = Router();

// ─── Helpers ──────────────────────────────────────────────────
function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function codeExpiry(): Date {
  const d = new Date();
  d.setMinutes(d.getMinutes() + 20);
  return d;
}

// ─── POST /api/v1/auth/register ──────────────────────────────
authRouter.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, password, full_name } = req.body;
    if (!email || !password) return res.status(400).json({ detail: 'Email y contraseña son requeridos' });

    const existing = await prisma.users.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ detail: 'Email ya registrado' });

    const hashed = await bcrypt.hash(password, 10);
    const code = generateCode();
    const expires = codeExpiry();

    // Verificar si SMTP está activo (hay credenciales en DB)
    const smtpActive = !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD
      && !process.env.SMTP_HOST.includes('mailtrap') === false || true);
    // Si no hay SMTP real, nace verificado
    const isVerified = false; // forzar verificación siempre; cambiar a `!smtpActive` si se desea

    const user = await prisma.users.create({
      data: {
        email, hashed_password: hashed, full_name,
        is_verified: isVerified,
        verification_code: isVerified ? null : code,
        verification_code_expires_at: isVerified ? null : expires,
      },
    });

    // Log
    await prisma.transaction_logs.create({
      data: { level: 'info', module: 'auth', message: `Nuevo usuario: ${email}`, user_id: user.id },
    });

    if (!isVerified) {
      sendEmailVerification(email, full_name || email, code).catch(console.error);
      return res.status(201).json({ message: 'Usuario creado, verifica tu correo', user_id: user.id, is_verified: false });
    }

    sendWelcomeEmail(email, full_name || email).catch(console.error);
    return res.status(201).json({ message: 'Usuario creado exitosamente', user_id: user.id, is_verified: true });
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── POST /api/v1/auth/verify-email ──────────────────────────
authRouter.post('/verify-email', async (req: Request, res: Response) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ detail: 'Email y código son requeridos' });

  const user = await prisma.users.findUnique({ where: { email } });
  if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (user.is_verified) return res.json({ message: 'La cuenta ya está verificada' });
  if (user.verification_code !== code) return res.status(400).json({ detail: 'Código incorrecto' });
  if (!user.verification_code_expires_at || user.verification_code_expires_at < new Date()) {
    return res.status(400).json({ detail: 'El código ha expirado, solicita uno nuevo' });
  }

  await prisma.users.update({
    where: { email },
    data: { is_verified: true, verification_code: null, verification_code_expires_at: null },
  });

  sendWelcomeEmail(email, user.full_name || email).catch(console.error);
  return res.json({ message: 'Cuenta verificada exitosamente' });
});

// ─── POST /api/v1/auth/resend-verification ───────────────────
authRouter.post('/resend-verification', async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ detail: 'Email es requerido' });

  const user = await prisma.users.findUnique({ where: { email } });
  if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (user.is_verified) return res.json({ message: 'La cuenta ya está verificada' });

  const code = generateCode();
  await prisma.users.update({
    where: { email },
    data: { verification_code: code, verification_code_expires_at: codeExpiry() },
  });

  sendEmailVerification(email, user.full_name || email, code).catch(console.error);
  return res.json({ message: 'Código reenviado' });
});

// ─── PATCH /api/v1/auth/update-unverified-email ──────────────
authRouter.patch('/update-unverified-email', async (req: Request, res: Response) => {
  const { email, new_email } = req.body;
  if (!email || !new_email) return res.status(400).json({ detail: 'Email actual y nuevo son requeridos' });

  const user = await prisma.users.findUnique({ where: { email } });
  if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (user.is_verified) return res.status(400).json({ detail: 'No se puede cambiar el correo de una cuenta verificada' });

  const exists = await prisma.users.findUnique({ where: { email: new_email } });
  if (exists) return res.status(400).json({ detail: 'El nuevo email ya está registrado' });

  const code = generateCode();
  await prisma.users.update({
    where: { email },
    data: { email: new_email, verification_code: code, verification_code_expires_at: codeExpiry() },
  });

  sendEmailVerification(new_email, user.full_name || new_email, code).catch(console.error);
  return res.json({ message: 'Email actualizado y código enviado' });
});

// ─── POST /api/v1/auth/login ──────────────────────────────────
authRouter.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    const user = await prisma.users.findUnique({ where: { email } });
    if (!user || !user.is_active) return res.status(401).json({ detail: 'Credenciales incorrectas' });

    const valid = await bcrypt.compare(password, user.hashed_password);
    if (!valid) return res.status(401).json({ detail: 'Credenciales incorrectas' });

    // Obtener permisos del rol
    const rolePerms = await prisma.role_permissions.findMany({
      where: { role: user.role },
      include: { permissions: true },
    });
    const permissions = rolePerms.map((rp: any) => rp.permissions.code);

    const expireHours = parseInt(process.env.JWT_EXPIRE_HOURS || '8');
    const token = jwt.sign(
      { sub: user.email, role: user.role, id: user.id },
      process.env.JWT_SECRET!,
      { expiresIn: expireHours * 3600 }
    );

    return res.json({
      access_token: token,
      token_type: 'bearer',
      user: {
        id: user.id,
        email: user.email,
        full_name: user.full_name || '',
        role: user.role,
        is_verified: user.is_verified,
        permissions,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ detail: err.message });
  }
});

// ─── GET /api/v1/auth/me ─────────────────────────────────────
authRouter.get('/me', authenticate, async (req: Request, res: Response) => {
  const user = await prisma.users.findUnique({
    where: { id: req.user!.id },
    select: {
      id: true, email: true, full_name: true, phone: true,
      avatar_url: true, rfc: true, 
      company_name: true, role: true, is_active: true,
      is_verified: true, created_at: true,
    },
  });

  if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });

  // Obtener permisos actualizados
  const rolePerms = await prisma.role_permissions.findMany({
    where: { role: user.role },
    include: { permissions: true },
  });
  const permissions = rolePerms.map((rp: any) => rp.permissions.code);

  return res.json({ ...user, permissions });
});

// ─── PUT /api/v1/auth/me ─────────────────────────────────────
authRouter.put('/me', authenticate, async (req: Request, res: Response) => {
  const { full_name, phone, rfc } = req.body;
  const user = await prisma.users.update({
    where: { id: req.user!.id },
    data: { full_name, phone, rfc },
  });
  return res.json({ id: user.id, email: user.email, full_name: user.full_name, rfc: user.rfc });
});

// ─── GET /api/v1/auth/users (Admin) ──────────────────────────
authRouter.get('/users', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  const { search, skip = 0, limit = 50 } = req.query;
  const where: any = { is_active: true };
  if (search) {
    where.OR = [
      { email: { contains: String(search) } },
      { full_name: { contains: String(search) } },
    ];
  }
  // Admin no ve webmasters
  if (req.user!.role === 'admin') where.role = { not: 'webmaster' };

  const users = await prisma.users.findMany({
    where,
    select: { id: true, email: true, full_name: true, role: true, is_active: true, rfc: true, created_at: true },
    orderBy: { full_name: 'asc' },
    skip: Number(skip),
    take: Number(limit),
  });
  return res.json(users);
});

// ─── PUT /api/v1/auth/users/:id (Admin) ──────────────────────
authRouter.put('/users/:id', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  const target = await prisma.users.findUnique({ where: { id: Number(req.params.id) } });
  if (!target) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (target.role === 'webmaster' && req.user!.role !== 'webmaster') {
    return res.status(403).json({ detail: 'No puedes modificar a un webmaster' });
  }

  const { full_name, role, email, is_active } = req.body;

  // Notificación si cambia el rol
  if (role && role !== target.role) {
    await prisma.notifications.create({
      data: {
        user_id: target.id,
        title: 'Cambio de Rol',
        message: `Tu rol en Biosäni ha sido actualizado a: ${role}.`,
        type: 'info',
      },
    });
  }

  await prisma.users.update({ where: { id: target.id }, data: { full_name, role, email, is_active } });
  return res.json({ message: 'Usuario actualizado' });
});

// ─── DELETE /api/v1/auth/users/:id (Admin) ───────────────────
authRouter.delete('/users/:id', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  const target = await prisma.users.findUnique({ where: { id: Number(req.params.id) } });
  if (!target) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (target.role === 'webmaster' && req.user!.role !== 'webmaster') {
    return res.status(403).json({ detail: 'No puedes eliminar a un webmaster' });
  }
  await prisma.users.update({ where: { id: target.id }, data: { is_active: false } });
  return res.json({ message: 'Usuario desactivado' });
});

// ─── POST /api/v1/auth/users/:id/change-password (Admin) ─────
authRouter.post('/users/:id/change-password', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  const { new_password } = req.body;
  if (!new_password) return res.status(400).json({ detail: 'Nueva contraseña requerida' });
  const hashed = await bcrypt.hash(new_password, 10);
  await prisma.users.update({ where: { id: Number(req.params.id) }, data: { hashed_password: hashed } });
  return res.json({ message: 'Contraseña actualizada exitosamente' });
});

// ─── GET /api/v1/auth/permissions (Webmaster/Admin con Permiso) ────────────────
authRouter.get('/permissions', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  const perms = await prisma.permissions.findMany();
  return res.json(perms);
});

// ─── GET /api/v1/auth/roles/:role/permissions (Webmaster/Admin con Permiso) ────
authRouter.get('/roles/:role/permissions', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  const rolePerms = await prisma.role_permissions.findMany({
    where: { role: req.params.role },
    include: { permissions: true },
  });
  return res.json({ role: req.params.role, permissions: rolePerms.map((rp: any) => rp.permissions.code) });
});

// ─── POST /api/v1/auth/roles/:role/permissions (Webmaster/Admin con Permiso) ───
authRouter.post('/roles/:role/permissions', authenticate, requirePermission('permissions:manage'), async (req: Request, res: Response) => {
  const { permissions } = req.body; // array de codes
  const role = req.params.role;

  // Eliminar permisos actuales del rol
  await prisma.role_permissions.deleteMany({ where: { role } });

  // Agregar los nuevos
  for (const code of permissions) {
    const perm = await prisma.permissions.findUnique({ where: { code } });
    if (perm) {
      await prisma.role_permissions.create({ data: { role, permission_id: perm.id } });
    }
  }

  return res.json({ message: `Permisos actualizados para el rol ${role}` });
});

// ─── GET /api/v1/auth/smtp-status ────────────────────────────
authRouter.get('/smtp-status', async (req: Request, res: Response) => {
  const cred = await prisma.email_credentials.findFirst({ where: { is_active: true } });
  return res.json({ smtp_active: !!cred });
});
