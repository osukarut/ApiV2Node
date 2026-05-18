import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import {
  sendWelcomeEmail,
  sendEmailVerification,
  sendPasswordResetEmail,
} from '../services/emailService';
import { createNotification } from '../services/notificationService';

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

// ─── Limitador para Auth (Fuerza Bruta) ──────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 10, // Máximo 10 intentos de login/registro
  message: { detail: 'Demasiados intentos. Intente de nuevo en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// ─── POST /api/v1/auth/register ──────────────────────────────
authRouter.post('/register', authLimiter, async (req: Request, res: Response) => {
  try {
    let { email, password, full_name } = req.body;
    if (!email || !password) return res.status(400).json({ detail: 'Email y contraseña son requeridos' });

    email = email.trim().toLowerCase();

    const existing = await prisma.users.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ detail: 'Email ya registrado' });

    const hashed = await bcrypt.hash(password, 10);
    const code = generateCode();
    const expires = codeExpiry();

    // FIX 29-30: Verificar si SMTP está activo (hay credenciales activas en DB o env)
    const dbSmtp = await prisma.email_credentials.findFirst({ where: { is_active: true } });
    const envSmtp = !!(process.env.SMTP_HOST && process.env.SMTP_USER);
    const smtpActive = !!dbSmtp || envSmtp;
    
    // Si no hay SMTP activo, el usuario nace verificado para evitar que se quede bloqueado
    const isVerified = !smtpActive;

    // Asignar rol de cliente por defecto (ID 3 segÃºn nuestra migraciÃ³n)
    const clientRole = await prisma.roles.findUnique({ where: { name: 'cliente' } });

    const user = await prisma.users.create({
      data: {
        email, hashed_password: hashed, full_name,
        is_verified: isVerified,
        role_id: clientRole?.id || 3,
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
  let { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ detail: 'Email y código son requeridos' });

  email = email.trim().toLowerCase();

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
  let { email } = req.body;
  if (!email) return res.status(400).json({ detail: 'Email es requerido' });

  email = email.trim().toLowerCase();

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
  let { email, new_email } = req.body;
  if (!email || !new_email) return res.status(400).json({ detail: 'Email actual y nuevo son requeridos' });

  email = email.trim().toLowerCase();
  new_email = new_email.trim().toLowerCase();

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
authRouter.post('/login', authLimiter, async (req: Request, res: Response) => {
  try {
    let { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ detail: 'Email y contraseña son requeridos' });

    email = email.trim().toLowerCase();

    const user = await prisma.users.findUnique({ 
      where: { email },
      include: { role_rel: true } 
    });
    if (!user || !user.is_active || !user.role_id) return res.status(401).json({ detail: 'Credenciales incorrectas' });

    const valid = await bcrypt.compare(password, user.hashed_password);
    if (!valid) return res.status(401).json({ detail: 'Credenciales incorrectas' });

    // Obtener permisos del rol mediante ID
    const rolePerms = await prisma.role_permissions.findMany({
      where: { role_id: user.role_id },
      include: { permission: true },
    });
    const permissions = rolePerms.map((rp: any) => rp.permission.code);

    const expireHours = parseInt(process.env.JWT_EXPIRE_HOURS || '8');
    const token = jwt.sign(
      { sub: user.email, role: user.role_rel?.name, role_id: user.role_id, id: user.id },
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
        role: user.role_rel?.name,
        role_id: user.role_id,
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
      avatar_url: true, rfc: true, role_id: true,
      company_name: true, is_active: true,
      is_verified: true, created_at: true,
      role_rel: { select: { name: true, display_name: true } },
    },
  });

  if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });

  // Obtener permisos actualizados mediante ID
  const rolePerms = await prisma.role_permissions.findMany({
    where: { role_id: user.role_id ?? undefined },
    include: { permission: true },
  });
  const permissions = rolePerms.map((rp: any) => rp.permission.code);

  return res.json({ ...user, role: user.role_rel?.name, permissions });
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
authRouter.get('/users', authenticate, requirePermission('users:view'), async (req: Request, res: Response) => {
  const { search, skip = 0, limit = 50 } = req.query;
  const where: any = {}; // Mostrar todos los usuarios para poder administrarlos
  if (search) {
    where.OR = [
      { email: { contains: String(search) } },
      { full_name: { contains: String(search) } },
    ];
  }
  // Solo webmaster puede ver otros webmasters
  if (req.user!.role !== 'webmaster') where.role_rel = { name: { not: 'webmaster' } };

  const users = await prisma.users.findMany({
    where,
    select: { 
      id: true, 
      email: true, 
      full_name: true, 
      is_active: true, 
      rfc: true, 
      created_at: true, 
      role_id: true,
      role_rel: { select: { name: true } } 
    },
    orderBy: { full_name: 'asc' },
    skip: Number(skip),
    take: Number(limit),
  });

  const mappedUsers = users.map(u => ({
    ...u,
    role: u.role_rel?.name || 'cliente'
  }));

  return res.json(mappedUsers);
});

// ─── POST /api/v1/auth/admin-create-user (Admin) ─────────────
authRouter.post('/admin-create-user', authenticate, requirePermission('users:manage'), async (req: Request, res: Response) => {
  console.log('[AUTH] Petición de creación administrativa recibida');
  try {
    let { email, password, full_name, role_id } = req.body;
    if (!email || !password || !role_id) return res.status(400).json({ detail: 'Datos incompletos' });

    email = email.trim().toLowerCase();

    const existing = await prisma.users.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ detail: 'Email ya registrado' });

    const roleObj = await prisma.roles.findUnique({ where: { id: Number(role_id) } });
    if (!roleObj) return res.status(400).json({ detail: 'El rol seleccionado no existe' });

    // Solo webmaster puede crear un usuario con el rol supremo
    if (roleObj.name === 'webmaster' && req.user!.role !== 'webmaster') {
      return res.status(403).json({ detail: 'No tienes permiso para crear usuarios con el rol supremo' });
    }

    const hashed = await bcrypt.hash(password, 10);
    
    const user = await prisma.users.create({
      data: {
        email,
        hashed_password: hashed,
        full_name,
        role_id: Number(role_id),
        is_verified: true, // AUTO-VERIFICADO por admin
        is_active: true
      }
    });

    createNotification({
        title: 'Nuevo Usuario Creado (Admin)',
        message: `${req.user?.full_name || req.user?.email} creó la cuenta de ${full_name} con rol ${roleObj.display_name.toUpperCase()}.`,
        type: 'Audit',
        link: '/admin/usuarios'
    });

    // Enviar correo de bienvenida directo
    sendWelcomeEmail(email, full_name || email).catch(console.error);

    return res.status(201).json({ message: 'Usuario creado exitosamente', user_id: user.id });
  } catch (err: any) {
    return res.status(500).json({ detail: err.message });
  }
});

// ─── PUT /api/v1/auth/users/:id (Admin) ──────────────────────
authRouter.put('/users/:id', authenticate, requirePermission('users:manage'), async (req: Request, res: Response) => {
  const target = await prisma.users.findUnique({ 
    where: { id: Number(req.params.id) },
    include: { role_rel: true }
  });
  if (!target) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (target.role_rel.name === 'webmaster' && req.user!.role !== 'webmaster') {
    return res.status(403).json({ detail: 'No puedes modificar a un webmaster' });
  }

  let { full_name, role_id, email, is_active } = req.body;

  if (email) {
    email = email.trim().toLowerCase();
    const existing = await prisma.users.findFirst({
      where: {
        email,
        id: { not: target.id }
      }
    });
    if (existing) {
      return res.status(400).json({ detail: 'El correo electrónico ya está registrado por otro usuario' });
    }
  }

  if (role_id === undefined) {
    return res.status(400).json({ detail: 'El rol_id es obligatorio' });
  }

  const targetRoleId = Number(role_id);
  const roleObj = await prisma.roles.findUnique({ where: { id: targetRoleId } });
  if (!roleObj) return res.status(400).json({ detail: 'El rol seleccionado no existe' });

  // Solo webmaster puede promover a un usuario al rol supremo
  if (roleObj.name === 'webmaster' && req.user!.role !== 'webmaster') {
    return res.status(403).json({ detail: 'No tienes permiso para promover a un usuario al rol supremo' });
  }

  // ─── AUDITORÍA DE PROMOCIÓN DE ROL ───
  if (targetRoleId !== target.role_id) {
    // 1. Notificación Personal al usuario afectado
    createNotification({
      title: 'Tu Rol ha Cambiado',
      message: `Tu nivel de acceso en BioSäni ha sido actualizado a: ${roleObj.display_name.toUpperCase()}.`,
      type: 'Promoción de Rol',
      userId: target.id,
      link: '/profile'
    });

    // 2. Notificación de Auditoría para el Staff (Gobernada por panel)
    createNotification({
      title: 'Promoción de Usuario',
      message: `${req.user?.full_name || req.user?.email} cambió el rol de ${target.full_name || target.email} al rol: ${roleObj.display_name.toUpperCase()}.`,
      type: 'Promoción de Rol',
      link: '/admin/usuarios'
    });
  }

  await prisma.users.update({ 
    where: { id: target.id }, 
    data: { 
        full_name, 
        role_id: targetRoleId, 
        email, 
        is_active 
    } 
  });
  return res.json({ message: 'Usuario actualizado' });
});

// ─── DELETE /api/v1/auth/users/:id (Admin) ───────────────────
authRouter.delete('/users/:id', authenticate, requirePermission('users:manage'), async (req: Request, res: Response) => {
  const target = await prisma.users.findUnique({ 
    where: { id: Number(req.params.id) },
    include: { role_rel: true }
  });
  if (!target) return res.status(404).json({ detail: 'Usuario no encontrado' });
  if (target.role_rel.name === 'webmaster' && req.user!.role !== 'webmaster') {
    return res.status(403).json({ detail: 'No puedes eliminar a un webmaster' });
  }
  await prisma.users.update({ where: { id: target.id }, data: { is_active: false } });
  return res.json({ message: 'Usuario desactivado' });
});

// ─── POST /api/v1/auth/users/:id/change-password (Admin) ─────
authRouter.post('/users/:id/change-password', authenticate, requirePermission('users:manage'), async (req: Request, res: Response) => {
  const { new_password } = req.body;
  if (!new_password) return res.status(400).json({ detail: 'Nueva contraseña requerida' });
  const hashed = await bcrypt.hash(new_password, 10);
  await prisma.users.update({ where: { id: Number(req.params.id) }, data: { hashed_password: hashed } });
  return res.json({ message: 'Contraseña actualizada exitosamente' });
});

// ─── GET /api/v1/auth/smtp-status ────────────────────────────
authRouter.get('/smtp-status', async (req: Request, res: Response) => {
  const cred = await prisma.email_credentials.findFirst({ where: { is_active: true } });
  return res.json({ smtp_active: !!cred });
});

// (Ruta smtp-status eliminada — era un duplicado de la línea 327)
// ─── POST /api/v1/auth/forgot-password ───────────────────────
authRouter.post('/forgot-password', async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ detail: 'Email es requerido' });

  const user = await prisma.users.findUnique({ where: { email } });
  if (!user) {
    // Por seguridad, no decimos si el usuario existe o no, pero retornamos éxito simulado
    return res.json({ message: 'Si el correo existe, se ha enviado un código de recuperación' });
  }

  const code = generateCode();
  const expires = codeExpiry();

  await prisma.users.update({
    where: { email },
    data: { verification_code: code, verification_code_expires_at: expires }
  });

  // Usamos el mismo template de verificación pero con contexto de reset
  sendPasswordResetEmail(email, user.full_name || email, code).catch(console.error);

  return res.json({ message: 'Se ha enviado un código de recuperación a tu correo' });
});

// ─── POST /api/v1/auth/reset-password ────────────────────────
authRouter.post('/reset-password', async (req: Request, res: Response) => {
  const { email, code, new_password } = req.body;
  if (!email || !code || !new_password) return res.status(400).json({ detail: 'Datos incompletos' });

  const user = await prisma.users.findUnique({ where: { email } });
  if (!user || user.verification_code !== code) {
    return res.status(400).json({ detail: 'Código o email incorrectos' });
  }

  if (!user.verification_code_expires_at || user.verification_code_expires_at < new Date()) {
    return res.status(400).json({ detail: 'El código ha expirado' });
  }

  const hashed = await bcrypt.hash(new_password, 10);
  await prisma.users.update({
    where: { email },
    data: { 
      hashed_password: hashed, 
      verification_code: null, 
      verification_code_expires_at: null,
      is_verified: true // Si resetea contraseña, validamos su correo de una vez
    }
  });

  createNotification({
    title: 'Nueva Contraseña Establecida',
    message: 'Has actualizado tu contraseña correctamente.',
    type: 'Security',
    userId: user.id,
    link: '/login'
  });

  return res.json({ message: 'Contraseña actualizada exitosamente' });
});
