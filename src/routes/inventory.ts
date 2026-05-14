import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import { upload } from '../middleware/upload';
import { createNotification } from '../services/notificationService';
import fs from 'fs';
import path from 'path';

export const inventoryRouter = Router();

// ─── GET /api/v1/inventory/ ───────────────────────────────────
inventoryRouter.get('/', async (req: Request, res: Response) => {
  const { category_id, search, is_offer, skip = 0, limit = 50, include_inactive, min_price, max_price, sort } = req.query;
  const where: any = {};
  
  if (include_inactive !== 'true') {
    where.is_active = true;
  }
  
  if (category_id) where.category_id = Number(category_id);
  if (search) {
    where.OR = [
      { name: { contains: String(search) } },
      { sku: { contains: String(search) } }
    ];
  }
  if (is_offer === 'true') where.is_offer = true;

  // Filtros de precio
  if (min_price || max_price) {
    where.price = {};
    if (min_price) where.price.gte = parseFloat(String(min_price));
    if (max_price) where.price.lte = parseFloat(String(max_price));
  }

  // Lógica de Ordenamiento
  let orderBy: any = { created_at: 'desc' }; // Default
  if (sort === 'price_asc') orderBy = { price: 'asc' };
  if (sort === 'price_desc') orderBy = { price: 'desc' };
  if (sort === 'name_asc') orderBy = { name: 'asc' };
  if (sort === 'best_selling') orderBy = { created_at: 'desc' };

  // Ejecutar búsqueda y conteo en paralelo
  const [products, total] = await Promise.all([
    prisma.products.findMany({
      where,
      include: { categories: true, product_images: true },
      skip: Number(skip),
      take: Number(limit),
      orderBy,
    }),
    prisma.products.count({ where })
  ]);

  // Validamos dinámicamente si las imágenes existen en el disco
  const processedProducts = products.map(product => {
    if (product.image_url && product.image_url.startsWith('/content/')) {
      const filePath = path.join(__dirname, '..', '..', product.image_url);
      if (!fs.existsSync(filePath)) {
        // Si no existe el archivo, limpiamos la URL para que el front use el fallback
        product.image_url = null;
      }
    }
    return product;
  });

  return res.json({ products: processedProducts, total });
});

// ─── GET /api/v1/inventory/max-price (Para calibrar el slider) ───
inventoryRouter.get('/max-price', async (req: Request, res: Response) => {
  const maxProduct = await prisma.products.findFirst({
    where: { is_active: true },
    orderBy: { price: 'desc' },
    select: { price: true }
  });
  return res.json({ max_price: maxProduct?.price || 1000 });
});

// ─── GET /api/v1/inventory/summary (Muestra resumen para el Admin) ─
inventoryRouter.get('/summary', authenticate, requirePermission('products:view'), async (req: Request, res: Response) => {
  const [active, inactive, total] = await Promise.all([
    prisma.products.count({ where: { is_active: true } }),
    prisma.products.count({ where: { is_active: false } }),
    prisma.products.count(),
  ]);
  return res.json({ active, inactive, total });
});

// ─── GET /api/v1/inventory/:id ────────────────────────────────
inventoryRouter.get('/:id', async (req: Request, res: Response) => {
  const product = await prisma.products.findUnique({
    where: { id: Number(req.params.id) },
    include: { categories: true, product_images: true },
  });
  if (!product) return res.status(404).json({ detail: 'Producto no encontrado' });
  return res.json(product);
});

// ─── POST /api/v1/inventory/ (Admin) ─────────────────────────
inventoryRouter.post('/', authenticate, requirePermission('products:create'), upload.array('images', 10), async (req: Request, res: Response) => {
  try {
    const { name, description, price, stock, sku, category_id, is_offer, offer_price } = req.body;
    const files = req.files as Express.Multer.File[];
    const imageUrl = files && files.length > 0
      ? `/content/products/${files[0].filename}`
      : null;

    const product = await prisma.products.create({
      data: {
        name, description, sku,
        price: parseFloat(price),
        stock: parseInt(stock),
        category_id: category_id ? parseInt(category_id) : null,
        is_offer: (is_offer === 'true' || is_offer === true),
        offer_price: offer_price ? parseFloat(offer_price) : null,
        image_url: imageUrl,
        product_images: files && files.length > 1 ? {
          create: files.slice(1).map((f, i) => ({
            image_url: `/content/products/${f.filename}`,
            order: i + 1,
          })),
        } : undefined,
      },
      include: { product_images: true },
    });

    createNotification({
      title: 'Nuevo Producto en Catálogo',
      message: `El producto "${name}" (SKU: ${sku}) ha sido agregado exitosamente.`,
      type: 'Producto Agregado',
      link: `/admin/productos`
    });

    return res.status(201).json(product);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── PUT /api/v1/inventory/:id (Admin) ───────────────────────
inventoryRouter.put('/:id', authenticate, requirePermission('products:edit'), async (req: Request, res: Response) => {
  try {
    const { id, product_images, categories, created_at, updated_at, image_url, ...safeData } = req.body;
    
    if (safeData.price) safeData.price = parseFloat(safeData.price);
    if (safeData.stock) safeData.stock = parseInt(safeData.stock);
    if (safeData.offer_price) safeData.offer_price = parseFloat(safeData.offer_price);
    if (safeData.category_id) safeData.category_id = parseInt(safeData.category_id);

    const product = await prisma.products.update({
      where: { id: Number(req.params.id) },
      data: safeData,
      include: { product_images: true },
    });

    createNotification({
      title: 'Producto Actualizado',
      message: `El producto "${product.name}" (SKU: ${product.sku}) fue modificado por ${req.user?.full_name || req.user?.email}.`,
      type: 'Producto Actualizado',
      link: `/admin/productos`
    });

    return res.json(product);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── POST /api/v1/inventory/:id/images ─────────────────────────
inventoryRouter.post('/:id/images', authenticate, requirePermission('products:edit'), async (req: Request, res: Response) => {
  try {
    const { image_url, sort_order } = req.body;
    const productId = Number(req.params.id);

    const newImage = await prisma.product_images.create({
      data: {
        product_id: productId,
        image_url,
        sort_order: sort_order || 0
      }
    });

    return res.status(201).json(newImage);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── DELETE /api/v1/inventory/:id/images/:imageId ──────────────
inventoryRouter.delete('/:id/images/:imageId', authenticate, requirePermission('products:edit'), async (req: Request, res: Response) => {
  try {
    const imageId = Number(req.params.imageId);

    await prisma.product_images.delete({
      where: { id: imageId }
    });

    return res.json({ message: 'Imagen eliminada correctamente' });
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── PUT /api/v1/inventory/:id/images/reorder ──────────────────
inventoryRouter.put('/:id/images/reorder', authenticate, requirePermission('products:edit'), async (req: Request, res: Response) => {
  try {
    const { image_ids } = req.body; // Array de IDs en el nuevo orden
    
    for (let i = 0; i < image_ids.length; i++) {
      await prisma.product_images.update({
        where: { id: image_ids[i] },
        data: { sort_order: i }
      });
    }

    return res.json({ message: 'Orden de imágenes actualizado' });
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── DELETE /api/v1/inventory/:id (Admin) ────────────────────
inventoryRouter.delete('/:id', authenticate, requirePermission('products:edit'), async (req: Request, res: Response) => {
  await prisma.products.update({
    where: { id: Number(req.params.id) },
    data: { is_active: false },
  });
  return res.json({ message: 'Producto desactivado correctamente' });
});
