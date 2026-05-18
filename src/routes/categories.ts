import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import NodeCache from 'node-cache';

export const categoriesRouter = Router();
const cache = new NodeCache({ stdTTL: 3600 }); // Cache por 1 hora

categoriesRouter.get('/', async (req: Request, res: Response) => {
  const cached = cache.get('all_categories');
  if (cached) return res.json(cached);

  const categories = await prisma.categories.findMany({
    where: { is_active: true },
    include: { subcategories: true },
    orderBy: { name: 'asc' },
  });
  
  cache.set('all_categories', categories);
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
categoriesRouter.post('/', authenticate, requirePermission('categories:manage'), async (req: Request, res: Response) => {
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
    cache.del('all_categories');
    return res.status(201).json(category);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── PUT /api/v1/categories/:id (Admin) ─────────────────────
categoriesRouter.put('/:id', authenticate, requirePermission('categories:manage'), async (req: Request, res: Response) => {
  try {
    const { subcategories, products, category_id, id, parent, ...safeData } = req.body;
    
    // Si viene parent_id en el front, mapearlo a parent_category_id
    if (safeData.parent_id !== undefined) {
      safeData.parent_category_id = safeData.parent_id;
      delete safeData.parent_id;
    }

    const target = await prisma.categories.findUnique({
      where: { category_id: Number(req.params.id) }
    });
    if (!target) return res.status(404).json({ detail: 'Categoría no encontrada' });

    // Blindaje de categorías protegidas (ej. Dental, Médico)
    if (target.is_protected) {
      if (safeData.name && safeData.name !== target.name) {
        return res.status(400).json({ detail: 'No se permite modificar el nombre de una categoría protegida del sistema' });
      }
      if (safeData.slug && safeData.slug.toLowerCase() !== target.slug.toLowerCase()) {
        return res.status(400).json({ detail: 'No se permite modificar el slug de una categoría protegida del sistema' });
      }
      if (safeData.parent_category_id !== undefined && safeData.parent_category_id !== null) {
        return res.status(400).json({ detail: 'Una categoría protegida del sistema no puede ser asignada como subcategoría' });
      }
    }

    const category = await prisma.categories.update({
      where: { category_id: Number(req.params.id) },
      data: safeData,
    });
    cache.del('all_categories');
    return res.json(category);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── DELETE /api/v1/categories/:id (Admin) ──────────────────
categoriesRouter.delete('/:id', authenticate, requirePermission('categories:manage'), async (req: Request, res: Response) => {
  const category = await prisma.categories.findUnique({
    where: { category_id: Number(req.params.id) },
  });
  if (!category) return res.status(404).json({ detail: 'Categoría no encontrada' });
  
  // Blindaje dinámico vía Base de Datos
  if (category.is_protected) {
    return res.status(400).json({ detail: 'Esta es una categoría protegida del sistema y no puede ser eliminada' });
  }

  await prisma.categories.update({
    where: { category_id: Number(req.params.id) },
    data: { is_active: false },
  });
  cache.del('all_categories');
  return res.json({ message: 'Categoría eliminada correctamente' });
});
