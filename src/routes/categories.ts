import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';

export const categoriesRouter = Router();

// ─── GET /api/v1/categories/ ──────────────────────────────────
categoriesRouter.get('/', async (req: Request, res: Response) => {
  const categories = await prisma.categories.findMany({
    where: { is_active: true },
    include: { subcategories: true },
    orderBy: { name: 'asc' },
  });
  return res.json(categories);
});

// ─── GET /api/v1/categories/by-slug/:slug ────────────────────
categoriesRouter.get('/by-slug/:slug', async (req: Request, res: Response) => {
  const category = await prisma.categories.findUnique({
    where: { slug: req.params.slug },
    include: { subcategories: true },
  });
  if (!category) return res.status(404).json({ detail: 'Categoría no encontrada' });
  return res.json(category);
});

// ─── GET /api/v1/categories/:id ──────────────────────────────
categoriesRouter.get('/:id', async (req: Request, res: Response) => {
  const category = await prisma.categories.findUnique({
    where: { category_id: Number(req.params.id) },
    include: { subcategories: true },
  });
  if (!category) return res.status(404).json({ detail: 'Categoría no encontrada' });
  return res.json(category);
});

// ─── POST /api/v1/categories/ (Admin) ───────────────────────
categoriesRouter.post('/', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  try {
    const { name, slug, description, parent_category_id, parent_id, image_url } = req.body;
    const existing = await prisma.categories.findFirst({
      where: { OR: [{ name }, { slug }] },
    });
    if (existing) return res.status(400).json({ detail: 'El nombre o slug ya existe' });

    const category = await prisma.categories.create({
      data: { 
        name, 
        slug, 
        description, 
        parent_category_id: parent_category_id || parent_id || null, 
        image_url 
      },
    });
    return res.status(201).json(category);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── PUT /api/v1/categories/:id (Admin) ─────────────────────
categoriesRouter.put('/:id', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  try {
    const { subcategories, products, category_id, id, parent, ...safeData } = req.body;
    
    // Si viene parent_id en el front, mapearlo a parent_category_id
    if (safeData.parent_id !== undefined) {
      safeData.parent_category_id = safeData.parent_id;
      delete safeData.parent_id;
    }

    const category = await prisma.categories.update({
      where: { category_id: Number(req.params.id) },
      data: safeData,
    });
    return res.json(category);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── DELETE /api/v1/categories/:id (Admin) ──────────────────
categoriesRouter.delete('/:id', authenticate, requireRole('admin'), async (req: Request, res: Response) => {
  const category = await prisma.categories.findUnique({
    where: { category_id: Number(req.params.id) },
  });
  if (!category) return res.status(404).json({ detail: 'Categoría no encontrada' });
  if (['dental', 'médico', 'medico'].includes(category.name.toLowerCase())) {
    return res.status(400).json({ detail: 'No puedes eliminar categorías raíz' });
  }
  await prisma.categories.update({
    where: { category_id: Number(req.params.id) },
    data: { is_active: false },
  });
  return res.json({ message: 'Categoría eliminada correctamente' });
});
