import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requirePermission } from '../middleware/auth';

export const couponsRouter = Router();

// ==========================================
// PUBLIC: Validar un cupón en Checkout
// ==========================================
couponsRouter.post('/validate', async (req: Request, res: Response) => {
  const { code, cart_total } = req.body;

  if (!code) return res.status(400).json({ detail: 'Código requerido' });

  try {
    const siteConfig = await prisma.site_config.findFirst();
    if (!siteConfig?.enable_coupons) {
      return res.status(403).json({ detail: 'Los cupones de descuento están deshabilitados en este momento.' });
    }

    const coupon = await prisma.coupons.findUnique({ where: { code: code.toUpperCase() } });

    if (!coupon || !coupon.is_active) {
      return res.status(404).json({ detail: 'Cupón inválido o inactivo' });
    }

    const now = new Date();
    if (coupon.starts_at && new Date(coupon.starts_at) > now) {
      return res.status(400).json({ detail: 'Este cupón aún no es válido' });
    }
    if (coupon.expires_at && new Date(coupon.expires_at) < now) {
      return res.status(400).json({ detail: 'Este cupón ha expirado' });
    }

    if (coupon.usage_limit && coupon.used_count >= coupon.usage_limit) {
      return res.status(400).json({ detail: 'Este cupón ha alcanzado su límite de uso' });
    }

    if (coupon.min_order_amount && cart_total && cart_total < Number(coupon.min_order_amount)) {
      return res.status(400).json({ detail: `El monto mínimo para usar este cupón es $${coupon.min_order_amount}` });
    }

    return res.json({
      id: coupon.id,
      code: coupon.code,
      type: coupon.type,
      value: Number(coupon.value),
      max_discount: coupon.max_discount ? Number(coupon.max_discount) : null
    });
  } catch (error: any) {
    console.error(error);
    return res.status(500).json({ detail: 'Error al validar cupón' });
  }
});

// ==========================================
// ADMIN: Gestión de Cupones
// ==========================================
couponsRouter.get('/', authenticate, requirePermission('coupons:view'), async (req: Request, res: Response) => {
  const coupons = await prisma.coupons.findMany({ orderBy: { created_at: 'desc' } });
  return res.json(coupons);
});

couponsRouter.post('/', authenticate, requirePermission('coupons:manage'), async (req: Request, res: Response) => {
  try {
    const data = { ...req.body, code: req.body.code.toUpperCase() };
    const coupon = await prisma.coupons.create({ data });
    return res.json(coupon);
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(400).json({ detail: 'Este código ya existe' });
    }
    return res.status(500).json({ detail: 'Error al crear cupón', error: error.message });
  }
});

couponsRouter.put('/:id', authenticate, requirePermission('coupons:manage'), async (req: Request, res: Response) => {
  try {
    const data = { ...req.body };
    if (data.code) data.code = data.code.toUpperCase();
    const coupon = await prisma.coupons.update({ where: { id: Number(req.params.id) }, data });
    return res.json(coupon);
  } catch (error: any) {
    return res.status(500).json({ detail: 'Error al actualizar cupón' });
  }
});

couponsRouter.delete('/:id', authenticate, requirePermission('coupons:manage'), async (req: Request, res: Response) => {
  try {
    await prisma.coupons.delete({ where: { id: Number(req.params.id) } });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ detail: 'Error al eliminar cupón' });
  }
});
