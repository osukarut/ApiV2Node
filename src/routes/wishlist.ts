import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';

export const wishlistRouter = Router();

// ─── GET /api/v1/wishlist/ ────────────────────────────────────
wishlistRouter.get('/', authenticate, async (req: Request, res: Response) => {
  const items = await prisma.wishlist_items.findMany({
    where: { user_id: req.user!.id },
  });
  return res.json(items);
});

// ─── POST /api/v1/wishlist/ ───────────────────────────────────
wishlistRouter.post('/', authenticate, async (req: Request, res: Response) => {
  const { product_id } = req.body;
  const exists = await prisma.wishlist_items.findFirst({
    where: { user_id: req.user!.id, product_id: Number(product_id) },
  });
  if (exists) return res.status(400).json({ detail: 'Producto ya en lista de deseos' });

  const item = await prisma.wishlist_items.create({
    data: { user_id: req.user!.id, product_id: Number(product_id) },
  });
  return res.status(201).json(item);
});

// ─── DELETE /api/v1/wishlist/:product_id ─────────────────────
wishlistRouter.delete('/:product_id', authenticate, async (req: Request, res: Response) => {
  await prisma.wishlist_items.deleteMany({
    where: { user_id: req.user!.id, product_id: Number(req.params.product_id) },
  });
  return res.json({ message: 'Eliminado de lista de deseos' });
});
