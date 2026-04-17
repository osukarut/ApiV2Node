import { Router, Request, Response } from 'express';
import * as XLSX from 'xlsx';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { upload } from '../middleware/upload';
import { createNotification } from '../services/notificationService';
import fs from 'fs';

export const bulkUploadRouter = Router();

// ─── GET /api/v1/bulk-upload/template (PROFESIONAL) ──────────
bulkUploadRouter.get('/template', async (req: Request, res: Response) => {
    try {
        // 1. Obtener categorías para la hoja de referencia
        const categories = await prisma.categories.findMany({
            select: { category_id: true, name: true }
        });

        // 2. Definir Columnas Reales (Basado en schema.prisma)
        const templateData = [
            {
                sku: 'PROD-001',
                barcode: '750123456789',
                name: 'Nombre del Producto',
                description: 'Descripción detallada',
                price: 150.50,
                cost: 100.00,
                stock: 50,
                min_stock: 5,
                category_id: categories.length > 0 ? categories[0].category_id : 1,
                unit_of_measure: 'Pieza',
                is_offer_SI_NO: 'NO',
                offer_price: 0,
                has_iva_SI_NO: 'SI',
                weight_kg: 0.5,
                height_cm: 10,
                width_cm: 10,
                depth_cm: 10
            }
        ];

        const categoryRef = categories.map(c => ({
            ID: c.category_id,
            Nombre_Categoria: c.name
        }));

        // 3. Generar Libro de Excel
        const wb = XLSX.utils.book_new();
        const wsProducts = XLSX.utils.json_to_sheet(templateData);
        XLSX.utils.book_append_sheet(wb, wsProducts, "PLANTILLA PRODUCTOS");
        
        const wsCats = XLSX.utils.json_to_sheet(categoryRef);
        XLSX.utils.book_append_sheet(wb, wsCats, "REFERENCIA CATEGORIAS");

        // 4. Enviar
        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Disposition', 'attachment; filename=Biosani_Bulk_Upload_V2.xlsx');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return res.send(buffer);

    } catch (error: any) {
        console.error('[TEMPLATE ERROR]', error);
        return res.status(500).json({ detail: 'Error al generar la plantilla estructurada' });
    }
});

// ─── POST /api/v1/bulk-upload/upload (Alias para /bulk-upload) ──────
bulkUploadRouter.post(['/upload', '/bulk-upload'], authenticate, requireRole('admin', 'webmaster'), upload.single('file'), async (req: Request, res: Response) => {
    try {
        if (!req.file) return res.status(400).json({ detail: 'Archivo no encontrado' });

        // 1. Cargar Excel a Memoria
        const workbook = XLSX.read(req.file.path, { type: 'file' });
        const data = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]) as any[];

        let created = 0;
        let updated = 0;
        let errors = [];

        // 2. Procesar Iterativamente
        for (const row of data) {
            try {
                const sku = String(row.sku || '').trim();
                if (!sku) continue;

                const payload: any = {
                    name: String(row.name || 'Sin nombre'),
                    description: String(row.description || ''),
                    price: parseFloat(row.price) || 0,
                    cost: parseFloat(row.cost) || 0,
                    stock: parseInt(row.stock) || 0,
                    min_stock: parseInt(row.min_stock) || 5,
                    category_id: parseInt(row.category_id) || null,
                    unit_of_measure: String(row.unit_of_measure || 'Unidad'),
                    barcode: String(row.barcode || ''),
                    is_offer: String(row.is_offer_SI_NO).toUpperCase() === 'SI',
                    offer_price: parseFloat(row.offer_price) || null,
                    has_iva: String(row.has_iva_SI_NO).toUpperCase() === 'SI',
                    weight_kg: parseFloat(row.weight_kg) || 0,
                    width_cm: parseFloat(row.width_cm) || 0,
                    height_cm: parseFloat(row.height_cm) || 0,
                    depth_cm: parseFloat(row.depth_cm) || 0,
                    is_active: true
                };

                // Lógica de "UPSERT" 
                const exists = await prisma.products.findUnique({ where: { sku } });

                if (exists) {
                    await prisma.products.update({ where: { sku }, data: payload });
                    updated++;
                } else {
                    await prisma.products.create({ data: { ...payload, sku } });
                    created++;
                }
            } catch (err: any) {
                errors.push(`Error en fila ${row.sku || 'N/A'}: ${err.message}`);
            }
        }

        // Limpieza de archivo temporal
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);

        // Notiones Gobernables
        createNotification({
            title: 'Audit: Carga Masiva Realizada',
            message: `El usuario ${req.user?.full_name || req.user?.email} procesó ${data.length} ítems. (Nuevos: ${created}, Actualizados: ${updated}).`,
            type: 'Carga Masiva de Productos',
            link: '/admin/productos'
        });

        return res.json({
            status: 'success',
            processed: data.length,
            created,
            updated,
            errors: errors.length > 0 ? errors : []
        });

    } catch (error: any) {
        if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(500).json({ detail: 'Fallo crítico en el procesamiento del Excel' });
    }
});
