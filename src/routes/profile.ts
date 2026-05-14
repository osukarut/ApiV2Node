import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';

export const profileRouter = Router();

// ─── GET /api/v1/profile/ ────────────────────────────────────
profileRouter.get('/', authenticate, async (req: Request, res: Response) => {
  const user = await prisma.users.findUnique({
    where: { id: req.user!.id },
    select: {
      id: true, email: true, full_name: true, phone: true,
      avatar_url: true, rfc: true,
      fiscal_regime: true, billing_email: true,
      company_name: true, professional_license: true, specialty: true,
      birthdate: true, gender: true,
      role_rel: { select: { name: true } }, is_active: true, is_verified: true, created_at: true,
    },
  });
  if (user) (user as any).role = user.role_rel?.name;
  return res.json(user);
});

// ─── PUT /api/v1/profile/ ────────────────────────────────────
profileRouter.put('/', authenticate, async (req: Request, res: Response) => {
  try {
    const {
      full_name, phone, avatar_url, rfc, razon_social, fiscal_regime,
      billing_email, company_name, professional_license, specialty,
      birthdate, gender, address, city, state, zip_code, country,
    } = req.body;

    // Normalizar RFC a mayúsculas
    const normalizedRfc = rfc ? rfc.toUpperCase().trim() : undefined;

    const updated = await prisma.users.update({
      where: { id: req.user!.id },
      data: {
        full_name, phone, avatar_url,
        rfc: normalizedRfc, fiscal_regime, billing_email,
        company_name, professional_license, specialty,
        birthdate: birthdate ? new Date(birthdate) : undefined,
        gender,
      },
      select: {
        id: true, email: true, full_name: true, rfc: true,
        company_name: true, role_rel: { select: { name: true } }, is_verified: true,
      },
    });
    if (updated) (updated as any).role = updated.role_rel?.name;
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── POST /api/v1/profile/change-password ────────────────────
profileRouter.post('/change-password', authenticate, async (req: Request, res: Response) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password) {
    return res.status(400).json({ detail: 'Contraseña actual y nueva son requeridas' });
  }
  if (new_password.length < 6) {
    return res.status(400).json({ detail: 'La nueva contraseña debe tener al menos 6 caracteres' });
  }

  const user = await prisma.users.findUnique({ where: { id: req.user!.id } });
  if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });

  const valid = await bcrypt.compare(current_password, user.hashed_password);
  if (!valid) return res.status(400).json({ detail: 'La contraseña actual es incorrecta' });

  const hashed = await bcrypt.hash(new_password, 10);
  await prisma.users.update({ where: { id: user.id }, data: { hashed_password: hashed } });
  return res.json({ message: 'Contraseña actualizada exitosamente' });
});

// ─── GET /api/v1/profile/addresses ───────────────────────────
profileRouter.get('/addresses', authenticate, async (req: Request, res: Response) => {
  const addresses = await prisma.addresses.findMany({
    where: { user_id: req.user!.id, is_active: true },
    orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
  });
  return res.json(addresses);
});

// ─── POST /api/v1/profile/addresses ──────────────────────────
profileRouter.post('/addresses', authenticate, async (req: Request, res: Response) => {
  try {
    const { alias, label, full_name, phone, street, address, city, state, zip_code, zip, country, is_default, ext_number, int_number, neighborhood, references } = req.body;

    const count = await prisma.addresses.count({ where: { user_id: req.user!.id, is_active: true } });
    if (is_default || count === 0) {
      await prisma.addresses.updateMany({
        where: { user_id: req.user!.id },
        data: { is_default: false },
      });
    }

    const newAddress = await prisma.addresses.create({
      data: {
        user_id: req.user!.id,
        name: label || alias || 'Mi Dirección',
        full_name: full_name || req.user!.full_name || 'Cliente',
        phone: phone || '',
        address: street || address || '',
        city: city || '',
        state: state || '',
        zip: zip_code || zip || '',
        country: country || 'Mexico',
        is_default: is_default || count === 0,
        ext_number,
        int_number,
        neighborhood,
        references,
      },
    });
    return res.status(201).json(newAddress);
  } catch (err: any) {
    console.error('Error creating address:', err.message);
    return res.status(400).json({ detail: err.message });
  }
});

// ─── PUT /api/v1/profile/addresses/:id ───────────────────────
profileRouter.put('/addresses/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const addr = await prisma.addresses.findFirst({
      where: { id: Number(req.params.id), user_id: req.user!.id },
    });
    if (!addr) return res.status(404).json({ detail: 'Dirección no encontrada' });

    const { is_default, alias, street, zip_code, ...rest } = req.body;

    if (is_default) {
      await prisma.addresses.updateMany({
        where: { user_id: req.user!.id, id: { not: addr.id } },
        data: { is_default: false },
      });
    }

    const updated = await prisma.addresses.update({
      where: { id: addr.id },
      data: { 
        ...rest, 
        name: alias ?? addr.name,
        address: street ?? addr.address,
        zip: zip_code ?? addr.zip,
        is_default: is_default ?? addr.is_default 
      },
    });
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── DELETE /api/v1/profile/addresses/:id ────────────────────
profileRouter.delete('/addresses/:id', authenticate, async (req: Request, res: Response) => {
  const addr = await prisma.addresses.findFirst({
    where: { id: Number(req.params.id), user_id: req.user!.id },
  });
  if (!addr) return res.status(404).json({ detail: 'Dirección no encontrada' });

  const wasDefault = addr.is_default;
  await prisma.addresses.update({ where: { id: addr.id }, data: { is_active: false, is_default: false } });

  // Si era default, asignar la siguiente
  if (wasDefault) {
    const next = await prisma.addresses.findFirst({
      where: { user_id: req.user!.id, is_active: true },
    });
    if (next) await prisma.addresses.update({ where: { id: next.id }, data: { is_default: true } });
  }

  return res.json({ message: 'Dirección eliminada' });
});

// ─── GET /api/v1/profile/orders ──────────────────────────────
profileRouter.get('/orders', authenticate, async (req: Request, res: Response) => {
  const sales = await prisma.sales.findMany({
    where: { user_id: req.user!.id },
    include: {
      sale_details: {
        include: {
          products: { select: { id: true, name: true, image_url: true } },
        },
      },
      shipments: true,
      payments: true,
    },
    orderBy: { created_at: 'desc' },
  });
  return res.json(sales);
});
