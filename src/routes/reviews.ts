import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import Jimp from 'jimp';

export const reviewsRouter = Router();

// Usamos Memoria para que Sharp pueda comprimir la imagen ANTES de guardarla en disco
const storage = multer.memoryStorage();

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // Aceptamos hasta 10MB en RAM temporalmente
    fileFilter: (req, file, cb) => {
        const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.heic'];
        const ext = path.extname(file.originalname).toLowerCase();
        if (allowed.includes(ext) || file.mimetype.startsWith('image/')) cb(null, true);
        else cb(new Error('Solo se permiten imágenes'));
    }
});

// ==========================================
// PUBLIC/CUSTOMER: Obtener reseñas de producto
// ==========================================
reviewsRouter.get('/product/:id', async (req: Request, res: Response) => {
    try {
        const reviews = await prisma.reviews.findMany({
            where: { product_id: Number(req.params.id), status: 'approved' },
            include: {
                images: { where: { is_approved: true } },
                user: { select: { full_name: true, avatar_url: true } }
            },
            orderBy: { created_at: 'desc' }
        });
        return res.json(reviews);
    } catch (error: any) {
        return res.status(500).json({ detail: 'Error al obtener reseñas' });
    }
});

// ==========================================
// CUSTOMER: Crear reseña (con validación y compresión)
// ==========================================
reviewsRouter.post('/', authenticate, upload.array('images', 2), async (req: Request, res: Response) => {
    const user_id = req.user!.id;
    const { product_id, sale_id, rating, comment } = req.body;

    try {
        const sale = await prisma.sales.findFirst({
            where: { 
                id: Number(sale_id), 
                user_id: user_id, 
                shipping_status: 'delivered' 
            },
            include: { sale_details: true }
        });

        if (!sale) {
            return res.status(403).json({ detail: 'La orden no existe, no es tuya o aún no ha sido entregada.' });
        }

        const boughtProduct = sale.sale_details.find(d => d.product_id === Number(product_id));
        if (!boughtProduct) {
            return res.status(403).json({ detail: 'No compraste este producto en esta orden.' });
        }

        const review = await prisma.reviews.create({
            data: {
                product_id: Number(product_id),
                user_id: user_id,
                sale_id: Number(sale_id),
                rating: Number(rating),
                comment: comment || null,
                status: 'pending'
            }
        });

        // Procesamiento y compresión de imágenes con Sharp
        if (req.files && Array.isArray(req.files)) {
            const dir = path.join(__dirname, '..', '..', 'content', 'reviews');
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

            const imagePromises = req.files.slice(0, 2).map(async (file: any) => {
                const uniqueFilename = `${Date.now()}-${Math.round(Math.random() * 1e9)}.webp`;
                const outputPath = path.join(dir, uniqueFilename);

                // Comprimir y convertir a webp (máx 1000px ancho, calidad 80%) con Jimp
                const image = await Jimp.read(file.buffer);
                await image
                    .resize(1000, Jimp.AUTO)
                    .quality(80)
                    .writeAsync(outputPath);

                return prisma.review_images.create({
                    data: {
                        review_id: review.id,
                        image_url: `/content/reviews/${uniqueFilename}`,
                        is_approved: false
                    }
                });
            });
            await Promise.all(imagePromises);
        }

        await prisma.notifications.create({
            data: {
                title: "Nueva reseña de producto",
                message: `El usuario ha calificado un producto. Requiere moderación.`,
                type: "Nueva Reseña",
                target_role: "webmaster",
                link: "/admin/resenas"
            }
        });

        return res.json({ success: true, review });
    } catch (error: any) {
        console.error('Error al procesar la reseña:', error);
        return res.status(500).json({ detail: 'Error al procesar la reseña' });
    }
});

// ==========================================
// ADMIN: Obtener todas las reseñas
// ==========================================
reviewsRouter.get('/admin/all', authenticate, requirePermission('reviews:view'), async (req: Request, res: Response) => {
    try {
        const reviews = await prisma.reviews.findMany({
            include: {
                images: true
            },
            orderBy: { created_at: 'desc' }
        });
        
        const enriched = await Promise.all(reviews.map(async (r) => {
            const user = await prisma.users.findUnique({ where: { id: r.user_id }, select: { full_name: true, email: true } });
            const product = await prisma.products.findUnique({ where: { id: r.product_id }, select: { name: true, sku: true } });
            const sale = await prisma.sales.findUnique({ where: { id: r.sale_id }, select: { reference: true } });
            return { ...r, user, product, sale };
        }));

        return res.json(enriched);
    } catch (error: any) {
        return res.status(500).json({ detail: 'Error al obtener reseñas' });
    }
});

// ==========================================
// ADMIN: Editar, Borrar texto, o Aprobar Imágenes
// ==========================================
reviewsRouter.put('/admin/:id', authenticate, requirePermission('reviews:manage'), async (req: Request, res: Response) => {
    const { comment, status, image_approvals } = req.body;
    try {
        const review = await prisma.reviews.update({
            where: { id: Number(req.params.id) },
            data: { comment, status }
        });

        if (image_approvals) {
            const updatePromises = Object.entries(image_approvals).map(([imgId, isApproved]) => {
                return prisma.review_images.update({
                    where: { id: Number(imgId) },
                    data: { is_approved: Boolean(isApproved) }
                });
            });
            await Promise.all(updatePromises);
        }

        return res.json(review);
    } catch (error: any) {
        return res.status(500).json({ detail: 'Error al actualizar reseña' });
    }
});

reviewsRouter.delete('/admin/:id', authenticate, requirePermission('reviews:manage'), async (req: Request, res: Response) => {
    try {
        await prisma.reviews.delete({ where: { id: Number(req.params.id) } });
        return res.json({ success: true });
    } catch (error: any) {
        return res.status(500).json({ detail: 'Error al eliminar reseña' });
    }
});
