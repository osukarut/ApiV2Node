import { Router, Request, Response } from 'express';
import * as XLSX from 'xlsx';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import { upload } from '../middleware/upload';
import { createNotification } from '../services/notificationService';
import fs from 'fs';
import path from 'path';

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
                depth_cm: 10,
                sizes: 'S, M, L'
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

        // 4. Método Ultra-Robusto: Archivo físico temporal único + res.download
        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const tempPath = path.join(__dirname, `../../content/misc/template_${Date.now()}.xlsx`);
        
        // Asegurar que la carpeta existe
        const dir = path.dirname(tempPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        
        fs.writeFileSync(tempPath, buffer);
        
        return res.download(tempPath, 'Biosani_Plantilla_Productos.xlsx', (err) => {
            if (err) console.error('Error en download:', err);
            // Borramos el archivo después de enviarlo para no llenar el disco
            if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        });

    } catch (error: any) {
        console.error('[TEMPLATE ERROR]', error);
        return res.status(500).json({ detail: 'Error al generar la plantilla estructurada' });
    }
});

// ─── POST /api/v1/bulk-upload/upload (Alias para /bulk-upload) ──────
bulkUploadRouter.post(['/upload', '/bulk-upload'], authenticate, requirePermission('bulk_upload:execute'), upload.single('file'), async (req: Request, res: Response) => {
    try {
        if (!req.file) return res.status(400).json({ detail: 'Archivo no encontrado' });

        // 1. Cargar todas las categorías para la resolución dinámica por nombre
        const allCategories = await prisma.categories.findMany({ where: { is_active: true } });
        const categoryMap = new Map<string, number>();
        const normalizeText = (text: string) => 
            text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

        allCategories.forEach(cat => {
            categoryMap.set(normalizeText(cat.name), cat.category_id);
        });

        // Auxiliar: Sanitizador de formatos de dinero (elimina $, comas y espacios)
        const sanitizeNumber = (val: any): number => {
            if (val === undefined || val === null) return 0;
            const cleanStr = String(val).replace(/[\$,\s]/g, '');
            const num = parseFloat(cleanStr);
            return isNaN(num) ? 0 : num;
        };

        // Auxiliar: Resolvedor inteligente de Category IDs por texto o número
        const resolveCategoryId = (val: any): number | null => {
            if (val === undefined || val === null) return null;
            const rawVal = String(val).trim();
            if (!rawVal) return null;

            // Si es un número (ej. "1")
            if (/^\d+$/.test(rawVal)) {
                const id = parseInt(rawVal);
                const exists = allCategories.some(c => c.category_id === id);
                return exists ? id : null;
            }

            // Si es el nombre (ej. "Dental" o "Medico")
            const normalizedName = normalizeText(rawVal);
            return categoryMap.get(normalizedName) || null;
        };

        // 2. Cargar Excel a Memoria
        const workbook = XLSX.read(req.file.path, { type: 'file' });
        const data = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]) as any[];

        let created = 0;
        let updated = 0;
        let errors = [];

        // 3. Procesar por Lotes (Chunks) con Transacción y Upsert
        const chunkSize = 50;
        let rowIndex = 1; // Fila 1 es el header, los datos empiezan en la 2
        
        for (let i = 0; i < data.length; i += chunkSize) {
            const chunk = data.slice(i, i + chunkSize);
            
            try {
                // Intentamos procesar el lote completo en una transacción
                await prisma.$transaction(async (tx) => {
                    for (const row of chunk) {
                        const sku = String(row.sku || '').trim();
                        if (!sku) continue;

                        const payload = {
                            name: String(row.name || 'Sin nombre'),
                            description: String(row.description || ''),
                            price: sanitizeNumber(row.price),
                            cost: sanitizeNumber(row.cost),
                            stock: parseInt(row.stock) || 0,
                            min_stock: parseInt(row.min_stock) || 5,
                            category_id: resolveCategoryId(row.category_id),
                            unit_of_measure: String(row.unit_of_measure || 'Unidad'),
                            barcode: String(row.barcode || ''),
                            is_offer: String(row.is_offer_SI_NO).toUpperCase() === 'SI',
                            offer_price: row.offer_price !== undefined ? sanitizeNumber(row.offer_price) : null,
                            has_iva: String(row.has_iva_SI_NO).toUpperCase() === 'SI',
                            weight_kg: parseFloat(row.weight_kg) || 0,
                            width_cm: parseFloat(row.width_cm) || 0,
                            height_cm: parseFloat(row.height_cm) || 0,
                            depth_cm: parseFloat(row.depth_cm) || 0,
                            sizes: String(row.sizes || ''),
                            is_active: true
                        };

                        await tx.products.upsert({
                            where: { sku },
                            update: payload,
                            create: { ...payload, sku }
                        });
                    }
                });
                
                updated += chunk.length; // Los contamos como procesados
                rowIndex += chunk.length;
            } catch (err: any) {
                // Si el lote falla, procesamos fila por fila para capturar el error específico
                let localRowIndex = rowIndex;
                for (const row of chunk) {
                    localRowIndex++;
                    const sku = String(row.sku || '').trim();
                    if (!sku) continue;

                    try {
                        const payload = {
                            name: String(row.name || 'Sin nombre'),
                            description: String(row.description || ''),
                            price: sanitizeNumber(row.price),
                            cost: sanitizeNumber(row.cost),
                            stock: parseInt(row.stock) || 0,
                            min_stock: parseInt(row.min_stock) || 5,
                            category_id: resolveCategoryId(row.category_id),
                            unit_of_measure: String(row.unit_of_measure || 'Unidad'),
                            barcode: String(row.barcode || ''),
                            is_offer: String(row.is_offer_SI_NO).toUpperCase() === 'SI',
                            offer_price: row.offer_price !== undefined ? sanitizeNumber(row.offer_price) : null,
                            has_iva: String(row.has_iva_SI_NO).toUpperCase() === 'SI',
                            weight_kg: parseFloat(row.weight_kg) || 0,
                            width_cm: parseFloat(row.width_cm) || 0,
                            height_cm: parseFloat(row.height_cm) || 0,
                            depth_cm: parseFloat(row.depth_cm) || 0,
                            sizes: String(row.sizes || ''),
                            is_active: true
                        };

                        await prisma.products.upsert({
                            where: { sku },
                            update: payload,
                            create: { ...payload, sku }
                        });
                        created++; // En el fallback podemos contar los que sí pasaron
                    } catch (rowErr: any) {
                        errors.push({
                            fila: localRowIndex,
                            sku: sku,
                            error: rowErr.message
                        });
                    }
                }
                rowIndex += chunk.length;
            }
        }

        // Limpieza de archivo temporal
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);

        // Notificaciones Gobernables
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
