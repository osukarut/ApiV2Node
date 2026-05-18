import { Router, Request, Response } from 'express';
import { MercadoPagoConfig, Preference, Payment as MPPayment } from 'mercadopago';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import { createNotification } from '../services/notificationService';
import { sendOrderConfirmationEmail, sendPaymentConfirmedEmail, sendOrderCancelledEmail, sendShipmentUpdateEmail } from '../services/emailService';

export const salesRouter = Router();

// --- Configurar Mercado Pago ---
const mp = new MercadoPagoConfig({
  accessToken: process.env.MERCADO_PAGO_ACCESS_TOKEN || 'TEST-XXXXXXXX',
});

// --- GET /api/v1/sales/config (Público para Frontend) ---
salesRouter.get('/config', async (req: Request, res: Response) => {
  try {
    const mpConfig = await prisma.payment_config.findFirst({
      where: { provider: 'mercadopago' }
    });

    return res.json({
      mercadopago: {
        is_active: mpConfig?.is_active || false,
        public_key: mpConfig?.public_key || null,
        is_sandbox: mpConfig?.is_sandbox || false
      },
      tienda: {
        is_active: true // Siempre activo por defecto
      }
    });
  } catch (err) {
    return res.status(500).json({ detail: 'Error al obtener configuración de pagos' });
  }
});

// --- GET /api/v1/sales/ (Admin) ---
salesRouter.get('/', authenticate, requirePermission('orders:view'), async (req: Request, res: Response) => {
  const { status, skip = 0, limit = 100 } = req.query;
  const where: any = {};
  if (status && status !== 'all') {
    where.payment_status = String(status);
  }

  const sales = await prisma.sales.findMany({
    where,
    include: {
      users: { select: { id: true, email: true, full_name: true, rfc: true } },
      sale_details: { include: { products: true } },
    },
    skip: Number(skip),
    take: Number(limit),
    orderBy: { created_at: 'desc' },
  });
  return res.json(sales);
});

// --- GET /api/v1/sales/my-sales/ (Compatibilidad Python/Frontend) ---
salesRouter.get('/my-sales', authenticate, async (req: Request, res: Response) => {
  const { skip = 0, limit = 100, status, search } = req.query;

  const where: any = {};

  // Si no es admin/webmaster/empleado, solo ve las suyas
  const userRole = (req.user!.role || '').toLowerCase();
  if (!['admin', 'webmaster', 'empleado'].includes(userRole)) {
    where.user_id = req.user!.id;
  }

  if (status && status !== 'all') {
    where.payment_status = String(status);
  }

  if (search) {
    const cleanSearch = String(search).replace('#', '').trim();
    if (!isNaN(Number(cleanSearch))) {
      where.id = Number(cleanSearch);
    }
  }

  const sales = await prisma.sales.findMany({
    where,
    include: {
      users: { select: { id: true, email: true, full_name: true, rfc: true } },
    },
    skip: Number(skip),
    take: Number(limit),
    orderBy: { created_at: 'desc' },
  });

  // Mapear para que el frontend reciba lo que espera
  const results = sales.map((s: any) => ({
    ...s,
    total_amount: Number(s.total_amount?.toString() || 0),
    shipping_cost: Number(s.shipping_cost?.toString() || 0),
    customer_email: s.users?.email || 'AnÃ³nimo',
    customer_name: s.users?.full_name || 'Sin Nombre',
    customer_rfc: s.users?.rfc || 'N/A'
  }));

  return res.json(results);
});

// --- POST /api/v1/sales/online (Crear Orden Online) ---
salesRouter.post('/online', authenticate, async (req: Request, res: Response) => {
  try {
    const { items, shipping_address, notes, shipping_cost, payment_method, shipping_city, shipping_state, shipping_zip, shipping_neighborhood } = req.body;
    const user = await prisma.users.findUnique({ where: { id: req.user!.id } });
    if (!user) return res.status(404).json({ detail: 'Usuario no encontrado' });

    // --- PROTECCIÓN ANTI-DUPLICADOS (Idempotencia) ---
    // Si el usuario ya creó una orden en los últimos 20 segundos ignoraremos la ráfaga
    const recentOrder = await prisma.sales.findFirst({
      where: {
        user_id: user.id,
        created_at: { gte: new Date(Date.now() - 20000) }, // 20 segundos
        payment_status: 'pending'
      },
      orderBy: { created_at: 'desc' }
    });

    if (recentOrder) {
      console.warn(`[SALES] Bloqueado intento de orden duplicada para usuario ${user.id} (Ráfaga detectada)`);
      return res.status(429).json({ detail: 'Ya hay un proceso de compra en curso. Por favor espera un momento.' });
    }

    // Obtener la tasa de IVA desde la base de datos (Ej: 16.00)
    const siteConfig = await prisma.site_config.findFirst();
    const taxRatePercent = siteConfig?.tax_rate ? Number(siteConfig.tax_rate) : 16.00;
    const taxMultiplier = 1 + (taxRatePercent / 100);

    // 1. Validar Stock y Calcular Totales
    let subtotal = 0;
    const enrichedItems = [];
    for (const item of items) {
      const productId = Number(item.product_id);
      if (!productId) continue;

      const product = await prisma.products.findUnique({ where: { id: productId } });
      if (!product || product.stock < item.quantity) {
        return res.status(400).json({ detail: `Stock insuficiente para: ${product?.name || 'producto'}` });
      }

      // Cálculo de precio base (Normal u Oferta)
      let basePrice = product.is_offer && product.offer_price ? Number(product.offer_price) : Number(product.price);

      // Aplicar IVA dinámico si corresponde
      const finalPrice = product.has_iva ? (basePrice * taxMultiplier) : basePrice;

      subtotal += finalPrice * item.quantity;
      enrichedItems.push({
        ...item,
        product_id: productId,
        unit_price: finalPrice,
        subtotal: finalPrice * item.quantity,
        product
      });
    }
    const shippingCostNum = Number(shipping_cost || 0);
    const total_amount = subtotal + shippingCostNum;
    const reference = `BIO-${Date.now()}-${user.id}`;

    // 2. Crear Venta y Descontar Stock (OPERACIÓN ATÓMICA)
    const { sale } = await prisma.$transaction(async (tx) => {
      // 1. Bloqueo a nivel de fila (FOR UPDATE) y validación de stock real en transacción
      for (const item of enrichedItems) {
        const products: any[] = await tx.$queryRaw`SELECT stock, name FROM products WHERE id = ${Number(item.product_id)} FOR UPDATE`;
        const product = products[0];
        
        if (!product || product.stock < item.quantity) {
          throw new Error(`Stock insuficiente para: ${product?.name || 'producto'}`);
        }
      }

      const newSale = await tx.sales.create({
        data: {
          reference,
          user_id: user.id,
          total_amount,
          subtotal,
          shipping_cost: shippingCostNum,
          payment_status: 'pending',
          delivery_type: payment_method === 'Tienda' ? 'pickup' : 'shipping',
          notes,
          shipping_address,
          shipping_city,
          shipping_state,
          shipping_zip,
          shipping_neighborhood,
          billing_name: user.full_name,
          billing_rfc: user.rfc,
          sale_details: {
            create: enrichedItems.map(i => ({
              product_id: Number(i.product_id),
              quantity: Number(i.quantity),
              unit_price: i.unit_price,
              subtotal: i.subtotal,
            })),
          },
        },
      });

      // Descontar stock dentro de la misma transacción
      for (const item of enrichedItems) {
        await tx.products.update({
          where: { id: Number(item.product_id) },
          data: { stock: { decrement: item.quantity } },
        });
      }

      return { sale: newSale };
    }, {
      timeout: 5000 // Timeout estricto de 5 segundos para evitar deadlocks
    });

    // ─── CENTINELA DE STOCK BAJO ───
    try {
      for (const item of enrichedItems) {
        const product = await prisma.products.findUnique({ where: { id: item.product_id } });
        if (product && product.stock <= (product.min_stock || 5)) {
          createNotification({
            title: '¡STOCK BAJO!',
            message: `Atención: El producto "${product.name}" tiene solo ${product.stock} unidades disponibles. Record de compra sugerido.`,
            type: 'Stock Bajo',
            link: `/admin/inventory`
          });
        }
      }
    } catch (stockErr) {
      console.warn('[STOCK CHECK ERROR]', stockErr);
    }

    if (payment_method === 'Tienda') {
      // A) CREAR REGISTRO CONTABLE EN TIENDA
      await prisma.sales_cash.create({
        data: {
          sale_id: sale.id,
          total: total_amount,
          payment_method: 'Tienda',
          user_id: user.id
        }
      });

      // B) Notificaciones Gobernables
      createNotification({
        title: 'Venta en Tienda',
        message: `El pedido #${sale.id} ha sido creado para pago directo en sucursal.`,
        type: 'Venta en Tienda',
        link: `/admin/pedidos`
      });

      createNotification({
        title: 'Resumen de tu Pedido',
        message: `Te esperamos en tienda para el pago del pedido #${sale.id}.`,
        type: 'Orden Creada',
        userId: user.id,
        link: `/profile`
      });

      return res.status(201).json({ message: "Pedido creado para pago en tienda", sale_id: sale.id, init_point: null });
    }

    // 4. Mercado Pago Preference - CARGAR DESDE DB
    const paymentConfig = await prisma.payment_config.findFirst({
      where: { provider: 'mercadopago', is_active: true }
    });

    if (!paymentConfig) {
      console.error('[SALES] Error: No hay configuración activa de Mercado Pago');
      return res.status(500).json({ detail: 'Configuración de Mercado Pago no encontrada en la base de datos' });
    }

    try {
      const dynamicMP = new MercadoPagoConfig({
        accessToken: paymentConfig.access_token,
      });

      // Usar URL de frontend desde ENV o fallback a localhost
      const origin = process.env.FRONTEND_URL || 'http://localhost:3000';
      const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1');

      // Lógica de Redirección Inteligente:
      // En Localhost Sandbox deshabilitamos auto_return para evitar error 400 de MP.
      // En Producción lo mantenemos activo si así se desea.
      const autoReturnParam = (paymentConfig.is_sandbox && isLocalhost) ? undefined : 'approved';

      const preference = new Preference(dynamicMP);

      const preferenceBody = {
        external_reference: String(sale.id),
        items: enrichedItems.map(i => ({
          id: String(i.product_id),
          title: i.product?.name || "Producto Biosäni",
          quantity: Number(i.quantity),
          unit_price: Number(Number(i.unit_price).toFixed(2)),
          currency_id: 'MXN',
        })),
        back_urls: {
          success: paymentConfig.success_url || `${origin}/checkout/success`,
          failure: paymentConfig.failure_url || `${origin}/checkout/failure`,
          pending: paymentConfig.pending_url || `${origin}/checkout/pending`,
        },
        auto_return: autoReturnParam,
        notification_url: paymentConfig.webhook_url || process.env.MP_WEBHOOK_URL,
        binary_mode: true,
      };

      // console.log(`[SALES] Enviando a MP:`, JSON.stringify(preferenceBody, null, 2));

      let prefResult;
      try {
        prefResult = await preference.create({ body: preferenceBody });
      } catch (mpErr: any) {
        console.error("[MERCADO_PAGO] Error detallado:", JSON.stringify(mpErr.cause || mpErr, null, 2));
        return res.status(500).json({
          detail: "Error al procesar el pago con Mercado Pago",
          inner: mpErr.message,
          mp_detail: mpErr.cause || null
        });
      }

      // console.log(`[SALES] Preferencia creada: ${prefResult.id}`);

      // Actualizar con ID de preferencia
      await prisma.sales.update({
        where: { id: sale.id },
        data: { mp_preference_id: prefResult.id }
      });

      // 5. Notificar al STAFF involucrado (Según configuración en /admin/notifications-control)
      createNotification({
        title: 'Nueva Venta Online',
        message: `El pedido #${sale.id} ha sido creado por ${user.full_name || user.email}. Esperando pago.`,
        type: 'Nueva Venta Online',
        link: `/admin/pedidos`
      }).catch(err => console.error('[NOTIF] Error:', err.message));

      // 6. Notificar a Usuario
      createNotification({
        title: 'Orden Creada',
        message: `Tu pedido #${sale.id} ha sido registrado. Tienes 48h para completarlo.`,
        type: 'Orden Creada',
        userId: user.id,
        link: `/profile`
      }).catch(err => console.error('[NOTIF] Error:', err.message));

      const emailItems = enrichedItems.map(i => ({
        name: i.product?.name || "Producto",
        quantity: Number(i.quantity),
        unit_price: Number(i.unit_price)
      }));

      // console.log(`[SALES] Enviando confirmación de pedido #${sale.id} a ${user.email}`);
      sendOrderConfirmationEmail(
        user.email,
        user.full_name || user.email,
        String(sale.id),
        emailItems,
        Number(total_amount),
        prefResult.init_point
      ).catch(err => console.error('[EMAIL] Error al enviar confirmación:', err.message));

      // console.log(`[SALES] Proceso completado exitosamente para venta #${sale.id}`);
      const finalInitPoint = paymentConfig.is_sandbox ? (prefResult.sandbox_init_point || prefResult.init_point) : prefResult.init_point;

      return res.status(201).json({
        message: "Pedido creado correctamente",
        sale_id: sale.id,
        preference_id: prefResult.id,
        init_point: finalInitPoint,
        public_key: paymentConfig.public_key
      });

    } catch (mpErr: any) {
      console.error('[MERCADO_PAGO] Error crítico:', mpErr.message);
      if (mpErr.response?.data) console.error('[MERCADO_PAGO] Detalle:', JSON.stringify(mpErr.response.data));
      return res.status(500).json({
        detail: 'Error al procesar el pago con Mercado Pago',
        inner: mpErr.message,
        mp_detail: mpErr.response?.data?.message || null
      });
    }

  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ detail: err.message });
  }
});

// --- POST /api/v1/sales/online/:id/retry-payment (Reintentar Pago) ---
salesRouter.post('/online/:id/retry-payment', authenticate, async (req: Request, res: Response) => {
  const saleId = Number(req.params.id);
  const sale = await prisma.sales.findUnique({
    where: { id: saleId },
    include: { sale_details: { include: { products: true } } }
  });

  if (!sale) return res.status(404).json({ detail: 'Venta no encontrada' });

  // Si no es el dueño de la orden, denegar
  if (sale.user_id !== req.user!.id) {
    return res.status(403).json({ detail: 'No tienes permiso para pagar esta orden' });
  }

  // Solo se puede reintentar si está pendiente
  if (sale.payment_status !== 'pending') {
    return res.status(400).json({ detail: 'Esta orden ya fue procesada o cancelada' });
  }

  // Mercado Pago Preference - CARGAR DESDE DB
  const paymentConfig = await prisma.payment_config.findFirst({
    where: { provider: 'mercadopago', is_active: true }
  });

  if (!paymentConfig) {
    return res.status(500).json({ detail: 'Configuración de Mercado Pago no encontrada' });
  }

  try {
    const dynamicMP = new MercadoPagoConfig({
      accessToken: paymentConfig.access_token,
    });

    const preference = new Preference(dynamicMP);
    const origin = process.env.FRONTEND_URL || 'http://localhost:3000';
    const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1');
    const autoReturnParam = (paymentConfig.is_sandbox && isLocalhost) ? undefined : 'approved';

    const preferenceBody = {
      external_reference: String(sale.id),
      items: sale.sale_details.map(i => ({
        id: String(i.product_id),
        title: i.products?.name || "Producto Biosäni",
        quantity: Number(i.quantity),
        unit_price: Number(Number(i.unit_price).toFixed(2)),
        currency_id: 'MXN',
      })),
      back_urls: {
        success: paymentConfig.success_url || `${origin}/checkout/success`,
        failure: paymentConfig.failure_url || `${origin}/checkout/failure`,
        pending: paymentConfig.pending_url || `${origin}/checkout/pending`,
      },
      auto_return: autoReturnParam,
      notification_url: paymentConfig.webhook_url || process.env.MP_WEBHOOK_URL,
      binary_mode: true,
    };

    const prefResult = await preference.create({ body: preferenceBody });

    // Actualizar con el nuevo ID de preferencia
    await prisma.sales.update({
      where: { id: sale.id },
      data: { mp_preference_id: prefResult.id }
    });

    const finalInitPoint = paymentConfig.is_sandbox ? (prefResult.sandbox_init_point || prefResult.init_point) : prefResult.init_point;

    return res.json({
      init_point: finalInitPoint,
      preference_id: prefResult.id
    });

  } catch (mpErr: any) {
    console.error('[MERCADO_PAGO] Error crítico en reintento:', mpErr.message);
    return res.status(500).json({ detail: 'Error al generar el link de pago' });
  }
});

// --- GET /api/v1/sales/online/:id/status (Sync Activo con Mercado Pago) ---
salesRouter.get('/online/:id/status', authenticate, async (req: Request, res: Response) => {
  const saleId = Number(req.params.id);
  const sale = await prisma.sales.findUnique({
    where: { id: saleId },
    include: { users: true }
  });

  if (!sale) return res.status(404).json({ detail: 'Venta no encontrada' });

  // Si no es admin y no es el dueño, denegar
  if (!['admin', 'webmaster', 'empleado'].includes(req.user!.role) && sale.user_id !== req.user!.id) {
    return res.status(403).json({ detail: 'No tienes permiso para ver esta orden' });
  }

  // --- MÁQUINA DE SINCRONIZACIÓN ---
  // Si en nuestra DB está pendiente, preguntémosle a Mercado Pago "por si acaso"
  if (sale.payment_status === 'pending') {
    try {
      const paymentConfig = await (prisma as any).payment_config.findFirst({
        where: { provider: 'mercadopago', is_active: true }
      });

      if (paymentConfig) {
        const client = new MercadoPagoConfig({ accessToken: paymentConfig.access_token });
        const payment = new MPPayment(client);

        // Buscar pagos por referencia externa (ID de nuestra venta)
        const searchResult = await payment.search({
          options: { external_reference: String(saleId) }
        });

        const approvedPayment = searchResult.results?.find((p: any) => p.status === 'approved');

        if (approvedPayment) {
          // console.log(`[SYNC] Pago encontrado para venta #${saleId}. Actualizando a Approved.`);

          await prisma.sales.update({
            where: { id: saleId },
            data: {
              payment_status: 'approved',
              mp_payment_id: String(approvedPayment.id),
              notes: `[SISTEMA] Pago validado vía Sincronización Automática. Ref: ${approvedPayment.id}`,
              updated_at: new Date()
            }
          });

          // Notificar al STAFF
          createNotification({
            title: 'Pago Validado (Sync)',
            message: `El pedido #${saleId} ha sido pagado con éxito (Auto-Sync).`,
            type: 'Pago Aprobado',
            link: `/admin/pedidos`
          });

          // Notificar al CLIENTE
          createNotification({
            title: '¡Pago Confirmado!',
            message: `Hemos recibido el pago de tu pedido #${saleId}. Iniciamos preparación.`,
            type: 'Pago Aprobado',
            userId: sale.user_id,
            link: `/profile`
          });

          return res.json({ status: 'approved', sale_id: saleId, updated: true });
        }
      }
    } catch (err: any) {
      console.error(`[SYNC ERROR] Venta #${saleId}:`, err.message);
    }
  }

  return res.json({ status: sale.payment_status, sale_id: sale.id });
});

// --- GET /api/v1/sales/verify-payment/:pid (Para sincronización de Frontend) ---
salesRouter.get('/verify-payment/:pid', async (req: Request, res: Response) => {
  const paymentId = req.params.pid;
  const saleId = req.query.sale_id ? Number(req.query.sale_id) : null;

  try {
    const paymentConfig = await prisma.payment_config.findFirst({
      where: { provider: 'mercadopago', is_active: true }
    });

    if (!paymentConfig) return res.status(500).json({ detail: 'Sin config de pago' });

    const client = new MercadoPagoConfig({ accessToken: paymentConfig.access_token });
    const mpPayment = new MPPayment(client);

    // Si es un pago simulado de sandbox o test local
    if (paymentId === "sandbox_simulated" && saleId) {
      return res.json({ status: "approved", sale_id: saleId });
    }

    const data = await mpPayment.get({ id: Number(paymentId) });
    const status = data.status;
    const externalReference = data.external_reference || saleId;

    if (status === 'approved' && externalReference) {
      // Sincronizar DB por si el webhook no ha llegado aún
      await prisma.sales.update({
        where: { id: Number(externalReference) },
        data: {
          payment_status: 'approved',
          mp_payment_id: String(paymentId)
        }
      });
    }

    return res.json({
      status,
      sale_id: externalReference,
      payment_id: paymentId
    });
  } catch (err: any) {
    console.error('[VERIFY_PAYMENT_ERROR]', err.message);
    return res.status(500).json({ detail: err.message });
  }
});

// --- PUT /api/v1/sales/online/:id/approve ---
salesRouter.put('/online/:id/approve', authenticate, requirePermission('orders:manage'), async (req: Request, res: Response) => {
  const saleId = Number(req.params.id);
  const sale = await prisma.sales.findUnique({ where: { id: saleId } });
  if (!sale) return res.status(404).json({ detail: 'Venta no encontrada' });

  const userName = req.user!.full_name || req.user!.email;
  const currentNotes = sale.notes || "";
  const logEntry = `\n[${new Date().toLocaleString('es-MX')}] Pago validado manualmente por ${userName} (${req.user!.role.toUpperCase()}).`;

  // Notificar al STAFF
  createNotification({
    title: 'Pago Aprobado Manualmente',
    message: `El pedido #${saleId} fue validado por ${userName}.`,
    type: 'Pago Aprobado',
    link: `/admin/pedidos`
  });

  // Notificar al CLIENTE
  createNotification({
    title: '¡Pago Validado!',
    message: `Tu pago para el pedido #${saleId} ha sido aprobado manualmente.`,
    type: 'Pago Aprobado',
    userId: sale.user_id,
    link: `/profile`
  });

  return res.json({ message: "Pago aprobado exitosamente", sale_id: saleId, status: "approved" });
});

// --- PUT /api/v1/sales/online/:id/cancel ---
salesRouter.put('/online/:id/cancel', authenticate, requirePermission('orders:manage'), async (req: Request, res: Response) => {
  const saleId = Number(req.params.id);
  const sale = await prisma.sales.findUnique({ where: { id: saleId }, include: { sale_details: true } });
  if (!sale) return res.status(404).json({ detail: 'Venta no encontrada' });

  await prisma.sales.update({
    where: { id: saleId },
    data: { payment_status: 'cancelled' }
  });

  // Devolver stock
  for (const item of sale.sale_details) {
    if (item.product_id) {
      await prisma.products.update({
        where: { id: Number(item.product_id) },
        data: { stock: { increment: item.quantity } }
      });
    }
  }

  // Notificar al STAFF
  createNotification({
    title: 'Orden Cancelada',
    message: `El pedido #${saleId} ha sido cancelado y el stock regresado al inventario.`,
    type: 'Venta Cancelada',
    link: `/admin/pedidos`
  });

  // Notificar al CLIENTE
  createNotification({
    title: 'Pedido Cancelado',
    message: `Tu pedido #${saleId} ha sido cancelado por falta de pago o solicitud manual.`,
    type: 'Venta Cancelada',
    userId: sale.user_id,
    link: `/profile`
  });

  return res.json({ message: "Orden cancelada y stock devuelto exitosamente" });
});

// --- PUT /api/v1/sales/online/:id/shipping ---
salesRouter.put('/online/:id/shipping', authenticate, requirePermission('orders:manage'), async (req: Request, res: Response) => {
  const saleId = Number(req.params.id);
  const { status, tracking_company, tracking_number } = req.body;

  // 1. Obtener la venta con el usuario asociado
  const sale = await prisma.sales.findUnique({
    where: { id: saleId },
    include: { users: true }
  });

  if (!sale) {
    return res.status(404).json({ detail: "Venta no encontrada" });
  }

  // 2. Transacción o actualización conjunta en DB
  await prisma.$transaction([
    // Actualizar Shipments (historial detallado de envíos)
    prisma.shipments.upsert({
      where: { sale_id: saleId },
      create: {
        sale_id: saleId,
        status: status.toUpperCase(),
        carrier: tracking_company,
        tracking_code: tracking_number
      },
      update: {
        status: status.toUpperCase(),
        carrier: tracking_company,
        tracking_code: tracking_number
      }
    }),
    // Sincronizar en la tabla de Sales principal
    prisma.sales.update({
      where: { id: saleId },
      data: {
        shipping_status: status.toLowerCase(),
        tracking_company: tracking_company || null,
        tracking_number: tracking_number || null
      }
    })
  ]);

  // 3. Crear notificación interna para la app
  createNotification({
    title: 'Actualización de Envío',
    message: `Tu pedido #${saleId} ha cambiado su estado logístico a: ${status === 'shipped' || status === 'sent' ? 'Enviado' : status === 'delivered' ? 'Entregado' : status}.`,
    type: 'Estado de Envío',
    userId: sale.user_id,
    link: `/profile`
  }).catch(err => console.error('[NOTIF] Error en notificación de envío:', err.message));

  // 4. Disparar correo de actualización si es enviado
  if ((status.toLowerCase() === 'shipped' || status.toLowerCase() === 'sent') && sale.users?.email) {
    sendShipmentUpdateEmail(
      sale.users.email,
      sale.users.full_name || sale.users.email,
      String(saleId),
      status,
      tracking_number,
      tracking_company
    ).catch(err => console.error('[EMAIL] Error al enviar actualización de envío:', err.message));
  }

  return res.json({ message: "Estado logístico actualizado con éxito", sale_id: saleId });
});

// --- POST /api/v1/sales/webhook ---
salesRouter.post('/webhook', async (req: Request, res: Response) => {
  const { action, type, data } = req.body;
  const paymentId = data?.id || req.query.id || req.query['data.id'];

  // NOTA: Mercado Pago envía notificaciones con diferentes estructuras. 
  // Nos interesa principalmente cuando el type es 'payment' o la acción es 'payment.created/updated'.
  if ((type === 'payment' || action?.includes('payment')) && paymentId) {
    try {
      const paymentConfig = await prisma.payment_config.findFirst({
        where: { provider: 'mercadopago', is_active: true }
      });

      if (!paymentConfig) {
        console.error('[Webhook] Error: No hay configuración activa de MP para validar el pago');
        return res.status(200).json({ ok: true }); // Respondemos 200 para evitar reintentos infinitos
      }

      const dynamicMP = new MercadoPagoConfig({ accessToken: paymentConfig.access_token });
      const payment = new MPPayment(dynamicMP);
      const paymentData = await payment.get({ id: Number(paymentId) });

      const status = paymentData.status; // 'approved', 'pending', etc.
      const externalReference = paymentData.external_reference; // Es el ID de nuestra venta (sale.id)

      if (externalReference && status === 'approved') {
        const saleId = Number(externalReference);

        const existingSale = await prisma.sales.findUnique({ where: { id: saleId } });
        const sale = await prisma.sales.update({
          where: { id: saleId },
          data: {
            payment_status: 'approved',
            mp_payment_id: String(paymentId),
            notes: (existingSale?.notes || "") + `\n[SISTEMA] Pago validado automáticamente vía Webhook de Mercado Pago. Ref: ${paymentId}`,
            updated_at: new Date()
          },
          include: {
            users: true,
            sale_details: { include: { products: true } }
          }
        });

        // 2. Crear registro contable en la tabla de Pagos
        await prisma.payments.upsert({
          where: { sale_id: saleId },
          create: {
            sale_id: saleId,
            transaction_id: String(paymentId),
            payment_method: 'Mercado Pago',
            amount_paid: Number(sale.total_amount),
            status: 'approved',
            gateway_response: JSON.stringify(paymentData)
          },
          update: {
            status: 'approved',
            transaction_id: String(paymentId)
          }
        });

        // 3. Crear registro en Shipments si no existe
        await prisma.shipments.upsert({
          where: { sale_id: saleId },
          create: {
            sale_id: saleId,
            status: sale.delivery_type === 'pickup' ? 'PICKUP' : 'PROCESSING',
            customer_name: sale.billing_name || sale.users.full_name,
            customer_rfc: sale.billing_rfc || sale.users.rfc,
            dest_address: sale.shipping_address,
            dest_city: sale.shipping_city,
            dest_state: sale.shipping_state,
            dest_zip: sale.shipping_zip
          },
          update: {}
        });

        // 3. Notificaciones
        createNotification({
          title: 'Pago Aprobado',
          message: `La orden #${saleId} ha sido pagada con éxito vía Mercado Pago.`,
          type: 'Pago Aprobado',
          targetRole: 'admin',
          link: `/admin/pedidos`
        });

        // 4. Enviar Correo de Confirmación
        try {
          await sendPaymentConfirmedEmail(
            sale.users.email,
            sale.users.full_name || 'Cliente',
            String(saleId),
            Number(sale.total_amount)
          );
        } catch (emailErr) {
          console.error("Error enviando email de confirmación:", emailErr);
        }

        // console.log(`[Webhook] Venta #${saleId} aprobada exitosamente.`);
      } else if (externalReference && (status === 'cancelled' || status === 'rejected' || status === 'refunded')) {
        const saleId = Number(externalReference);
        // console.log(`[Webhook] Pago para venta #${saleId} fallido o cancelado (${status}). Restaurando stock.`);

        // 1. Marcar como cancelada
        const sale = await prisma.sales.update({
          where: { id: saleId },
          data: { payment_status: 'cancelled', updated_at: new Date() },
          include: { sale_details: true }
        });

        // 2. Devolver stock
        for (const item of sale.sale_details) {
          if (item.product_id) {
            await prisma.products.update({
              where: { id: item.product_id },
              data: { stock: { increment: item.quantity } }
            });
          }
        }
      }
    } catch (error: any) {
      console.error("[Webhook Error]:", error.message);
      // Retornamos 200 de todas formas para que MP no reintente infinitamente si es un error de lógica nuestro
    }
  }

  return res.status(200).json({ ok: true });
});
