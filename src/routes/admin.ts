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
      pendingShipmentsCount,
      lowStockCount,
      recentSalesData,
      allProducts
    ] = await Promise.all([
      prisma.products.count({ where: { is_active: true } }),
      prisma.sales.count({ where: { payment_status: 'approved' } }),
      prisma.sales.aggregate({ 
        _sum: { total_amount: true }, 
        where: { payment_status: 'approved' } 
      }),
      prisma.shipments.count({ where: { status: 'PROCESSING' } }),
      prisma.products.count({ where: { stock: { lte: 5 }, is_active: true } }),
      prisma.sales.findMany({
        take: 5,
        orderBy: { created_at: 'desc' },
        include: { users: true }
      }),
      prisma.products.findMany({
        where: { is_active: true },
        select: { price: true, cost: true, stock: true, has_iva: true, is_offer: true, offer_price: true }
      })
    ]);

    let inventoryValRetail = 0;
    let inventoryValCost = 0;
    let projectedNetSales = 0; 

    allProducts.forEach(p => {
      const stock = Number(p.stock || 0);
      if (stock <= 0) return;

      const currentPrice = Number((p.is_offer && p.offer_price) ? p.offer_price : p.price);
      const currentCost = Number(p.cost || 0);

      // 1. Valuación Retail (Bruta - Lo que paga el cliente)
      inventoryValRetail += currentPrice * stock;

      // 2. Valuación Costo (Inversión real en estante)
      inventoryValCost += currentCost * stock;

      // 3. Proyección Neta (Descontando IVA si aplica)
      const priceWithoutIva = p.has_iva ? (currentPrice / 1.16) : currentPrice;
      projectedNetSales += priceWithoutIva * stock;
    });

    // 4. Utilidad REAL (Basada en Ventas Aprobadas)
    const completedSales = await prisma.sales.findMany({
      where: { payment_status: 'approved' },
      include: {
        sale_details: {
          include: { products: { select: { cost: true, has_iva: true } } }
        }
      }
    });

    let realNetProfit = 0;
    let totalCostSold = 0; // Inversión Recuperada (COGS)

    completedSales.forEach(sale => {
      sale.sale_details.forEach(detail => {
        const unitPrice = Number(detail.unit_price || 0);
        const quantity = Number(detail.quantity || 0);
        const cost = Number(detail.products?.cost || 0);
        
        // Descontar IVA del precio de venta para cálculo de utilidad real si aplica
        const isIvaProduct = detail.products?.has_iva || false;
        const netPrice = isIvaProduct ? (unitPrice / 1.16) : unitPrice;
        
        const itemCostTotal = cost * quantity;
        totalCostSold += itemCostTotal;
        realNetProfit += ((netPrice * quantity) - itemCostTotal);
      });
    });

    // 5. Utilidad POTENCIAL (Lo que hay en almacén)
    const projectedNetProfitVal = projectedNetSales - inventoryValCost;

    const totalRevenue = Number(totalRevenueData._sum.total_amount || 0);
    
    const result = {
      total_products: totalProducts || 0,
      total_sales_count: totalSalesCount || 0,
      total_revenue: totalRevenue || 0,
      total_shipping_revenue: (totalRevenue * 0.05) || 0,
      net_profit_products: realNetProfit || 0,
      cogs: totalCostSold || 0, // INVERSIÓN RECUPERADA
      inventory_val_cost: inventoryValCost || 0,
      inventory_val_retail: inventoryValRetail || 0,
      inventory_potential_profit: projectedNetProfitVal || 0,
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
