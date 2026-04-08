import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';

export const adminRouter = Router();

// ─── GET /api/v1/dashboard/stats (Compatibilidad Frontend) ───
adminRouter.get('/stats', authenticate, requireRole('admin', 'webmaster', 'empleado'), async (req: Request, res: Response) => {
  try {
    console.log('PRISMA KEYS:', Object.keys(prisma).filter(k => !k.startsWith('$')));
    const [
      totalProducts,
      totalSalesCount,
      totalRevenueData,
      inventoryValRetailArr,
      pendingShipmentsCount,
      lowStockCount,
      recentSalesData
    ] = await Promise.all([
      prisma.products.count({ where: { is_active: true } }),
      prisma.sales.count({ where: { payment_status: 'approved' } }),
      prisma.sales.aggregate({ 
        _sum: { total_amount: true }, 
        where: { payment_status: 'approved' } 
      }),
      prisma.products.findMany({ select: { price: true, stock: true } }),
      prisma.shipments.count({ where: { status: 'PROCESSING' } }),
      prisma.products.count({ where: { stock: { lte: 5 }, is_active: true } }),
      prisma.sales.findMany({
        take: 5,
        orderBy: { created_at: 'desc' },
        include: { users: true }
      })
    ]);

    const totalRevenue = Number(totalRevenueData._sum.total_amount || 0);
    const inventoryValRetail = inventoryValRetailArr.reduce((sum: number, p: any) => sum + (Number(p.price || 0) * (p.stock || 0)), 0);
    const inventoryValCost = inventoryValRetail * 0.6; // Estimado
    const netProfitProducts = totalRevenue * 0.3; // Estimación temporal 30% utilidad

    const result = {
      total_products: totalProducts || 0,
      total_sales_count: totalSalesCount || 0,
      total_revenue: totalRevenue || 0,
      total_shipping_revenue: (totalRevenue * 0.05) || 0,
      net_profit_products: netProfitProducts || 0,
      inventory_val_cost: inventoryValCost || 0,
      inventory_val_retail: inventoryValRetail || 0,
      pending_shipments: pendingShipmentsCount || 0,
      low_stock_products: lowStockCount || 0,
      recent_sales: (recentSalesData || []).map((s: any) => ({
        id: s.id,
        customer_email: s.users?.email || 'Anónimo',
        date: s.created_at || new Date(),
        amount: Number(s.total_amount || 0),
        status: (s.payment_status || 'PENDING').toLowerCase()
      }))
    };

    return res.json(result);
  } catch (error: any) {
    console.error('[STATS ERROR]', error);
    return res.status(500).json({ detail: 'Error al obtener estadísticas del dashboard', error: error.message });
  }
});

// ─── GET /api/v1/admin/users (Compatibilidad - aunque el front usa auth/users) ─
adminRouter.get('/users_legacy', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  const users = await prisma.users.findMany({
    select: {
      id: true, email: true, full_name: true, phone: true,
      role: true, is_active: true, rfc: true, created_at: true,
    },
    orderBy: { created_at: 'desc' },
  });
  return res.json(users);
});

// ─── PUT /api/v1/admin/users/:id (Admin) ─────────────────────
adminRouter.put('/users/:id', authenticate, requireRole('admin', 'webmaster'), async (req: Request, res: Response) => {
  const { role, is_active } = req.body;
  const user = await prisma.users.update({
    where: { id: Number(req.params.id) },
    data: { role, is_active },
    select: { id: true, email: true, role: true, is_active: true },
  });
  return res.json(user);
});
