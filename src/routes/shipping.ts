import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';

export const shippingRouter = Router();

// ─── GET /api/v1/shipping/shipments (Admin) ──────────────────
shippingRouter.get('/shipments', authenticate, requireRole('admin', 'webmaster', 'empleado'), async (req: Request, res: Response) => {
  const { status } = req.query;
  const where: any = {};
  if (status) where.status = String(status);

  const shipments = await prisma.shipments.findMany({
    where,
    include: {
      sales: {
        include: {
          users: { select: { id: true, email: true, full_name: true, rfc: true } },
          sale_details: { include: { products: true } },
        },
      },
    },
    orderBy: { created_at: 'desc' },
  });
  return res.json(shipments);
});

// ─── GET /api/v1/shipping/:id ────────────────────────────────
shippingRouter.get('/:id', authenticate, async (req: Request, res: Response) => {
  const shipment = await prisma.shipments.findUnique({
    where: { id: Number(req.params.id) },
    include: {
      sales: {
        include: {
          users: { select: { id: true, email: true, full_name: true, rfc: true } },
          sale_details: { include: { products: true } },
        },
      },
    },
  });
  if (!shipment) return res.status(404).json({ detail: 'Envío no encontrado' });
  return res.json(shipment);
});

// ─── POST /api/v1/shipping/ (Admin: crear guía) ──────────────
shippingRouter.post('/', authenticate, requireRole('admin', 'webmaster', 'empleado'), async (req: Request, res: Response) => {
  try {
    const { sale_id, delivery_type, tracking_code, carrier, shipping_cost, dest_address, dest_city, dest_state, dest_zip } = req.body;

    const sale = await prisma.sales.findUnique({
      where: { id: Number(sale_id) },
      include: { users: { include: { addresses: true } } },
    });
    if (!sale) return res.status(404).json({ detail: 'Orden no encontrada' });

    const shipment = await prisma.shipments.create({
      data: {
        sale_id: Number(sale_id),
        delivery_type,
        tracking_code,
        carrier,
        shipping_cost: shipping_cost ? Number(shipping_cost) : null,
        dest_address: dest_address || sale.users.addresses?.[0]?.address,
        dest_city: dest_city || sale.users.addresses?.[0]?.city,
        dest_state: dest_state || sale.users.addresses?.[0]?.state,
        dest_zip: dest_zip || sale.users.addresses?.[0]?.zip,
        customer_name: sale.billing_name || sale.users.full_name,
        customer_rfc: sale.billing_rfc || sale.users.rfc,
        status: 'PROCESSING',
      },
    });
    return res.status(201).json(shipment);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

// ─── POST /api/v1/shipping/quote (Calculador de Envío PRO) ───
shippingRouter.post('/quote', async (req: Request, res: Response) => {
  const { subtotal, zip_code } = req.body;
  const subtotalNum = Number(subtotal || 0);
  const cp = (zip_code || '').trim();

  // 1. Buscar en Zonas de la DB
  const zones = await prisma.shipping_zones.findMany({ where: { is_active: true } });
  let selectedZone = null;

  for (const zone of zones) {
    if (zone.postal_codes) {
      const list = zone.postal_codes.split(',').map(c => c.trim());
      if (list.includes(cp)) { selectedZone = zone; break; }
    }
    if (zone.cp_start && zone.cp_end) {
      if (cp >= zone.cp_start && cp <= zone.cp_end) { selectedZone = zone; break; }
    }
  }

  let cost = 250; // Tarifa base Foránea (Fuera de cobertura local)
  let reason = 'Tarifa fija de envío Nacional (Estafeta/DHL)';

  if (selectedZone) {
    const minFree = selectedZone.min_amount_free || 2500;
    const standard = selectedZone.standard_rate || 150;

    if (subtotalNum >= minFree) {
      cost = 0;
      reason = `¡Envío GRATIS en ${selectedZone.name}! (Compra > $${minFree})`;
    } else {
      cost = standard;
      const diff = minFree - subtotalNum;
      reason = `Costo fijo en ${selectedZone.name}. Te faltan $${diff.toFixed(2)} para envío gratis.`;
    }
  }

  return res.json({ 
    shipping_cost: cost, 
    reason,
    is_free: cost === 0,
    zone: selectedZone ? selectedZone.name : 'Nacional'
  });
});

// ─── PUT /api/v1/shipping/:id/status (Admin) ─────────────────
shippingRouter.put('/:id/status', authenticate, requireRole('admin', 'webmaster', 'empleado'), async (req: Request, res: Response) => {
  const { status, tracking_code, notes } = req.body;
  const shipmentId = Number(req.params.id);

  try {
    // 1. Obtener datos actuales del envío y la venta asociada
    const shipment = await prisma.shipments.findUnique({
      where: { id: shipmentId },
      include: { 
        sales: { 
          include: { sale_details: true } 
        } 
      }
    });

    if (!shipment) return res.status(404).json({ detail: 'Envío no encontrado' });

    // 2. Si el estatus cambia a RETURNED o CANCELLED y NO estaba ya en ese estado
    const isRestoring = (status === 'RETURNED' || status === 'CANCELLED') && 
                      (shipment.status !== 'RETURNED' && shipment.status !== 'CANCELLED');

    if (isRestoring && shipment.sales?.sale_details) {
      console.log(`[LOGISTICA] Restaurando stock para orden #${shipment.sale_id} por devolución.`);
      for (const item of shipment.sales.sale_details) {
        if (item.product_id) {
          await prisma.products.update({
            where: { id: item.product_id },
            data: { stock: { increment: item.quantity } }
          });
        }
      }
    }

    // 3. Actualizar el envío
    const updatedShipment = await prisma.shipments.update({
      where: { id: shipmentId },
      data: { status, tracking_code, notes },
    });

    // 4. Sincronizar con la tabla de ventas (para que el cliente lo vea en su perfil)
    await prisma.sales.update({
      where: { id: shipment.sale_id },
      data: { shipping_status: status.toLowerCase() }
    });

    return res.json(updatedShipment);
  } catch (error: any) {
    console.error("[SHIPPING ERROR]:", error.message);
    return res.status(500).json({ detail: 'Error al actualizar logística y stock' });
  }
});
