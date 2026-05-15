import { Router, Request, Response } from 'express';
import nodemailer from 'nodemailer';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';
import { createNotification } from '../services/notificationService';
import NodeCache from 'node-cache';

export const webmasterRouter = Router();
const cache = new NodeCache({ stdTTL: 3600 }); // Cache por 1 hora

// ===========================================================
// HOME FEATURES
// ===========================================================

webmasterRouter.get('/home-features', async (req: Request, res: Response) => {
  const cached = cache.get('home_features');
  if (cached) return res.json(cached);

  const features = await prisma.home_features.findMany({ orderBy: { sort_order: 'asc' } });
  cache.set('home_features', features);
  return res.json(features);
});

webmasterRouter.post('/home-features', authenticate, requirePermission('config:home'), async (req: Request, res: Response) => {
  const feature = await prisma.home_features.create({ data: req.body });
  cache.del('home_features');
  return res.status(201).json(feature);
});

webmasterRouter.put('/home-features/:id', authenticate, requirePermission('config:home'), async (req: Request, res: Response) => {
  const feature = await prisma.home_features.update({ where: { id: Number(req.params.id) }, data: req.body });
  cache.del('home_features');
  return res.json(feature);
});

webmasterRouter.delete('/home-features/:id', authenticate, requirePermission('config:home'), async (req: Request, res: Response) => {
  await prisma.home_features.delete({ where: { id: Number(req.params.id) } });
  cache.del('home_features');
  return res.status(204).send();
});

// ===========================================================
// WIDGETS
// ===========================================================

webmasterRouter.get('/widgets', async (req: Request, res: Response) => {
  const widgets = await prisma.widgets.findMany();
  return res.json(widgets);
});

webmasterRouter.get('/widgets/:type', async (req: Request, res: Response) => {
  const widget = await prisma.widgets.findUnique({ where: { type: req.params.type } });
  if (!widget) return res.status(404).json({ detail: 'Widget no encontrado' });
  return res.json(widget);
});

webmasterRouter.post('/widgets', authenticate, requirePermission('config:widgets'), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.widgets.findUnique({ where: { type: req.body.type } });
    if (existing) return res.status(400).json({ detail: 'Ya existe un widget con este tipo' });
    const widget = await prisma.widgets.create({ data: req.body });
    return res.status(201).json(widget);
  } catch (err: any) {
    return res.status(400).json({ detail: err.message });
  }
});

webmasterRouter.put('/widgets/:id', authenticate, requirePermission('config:widgets'), async (req: Request, res: Response) => {
  const widget = await prisma.widgets.update({ where: { id: Number(req.params.id) }, data: req.body });
  return res.json(widget);
});

webmasterRouter.delete('/widgets/:id', authenticate, requirePermission('config:widgets'), async (req: Request, res: Response) => {
  await prisma.widgets.delete({ where: { id: Number(req.params.id) } });
  return res.json({ message: 'Widget eliminado' });
});

// ===========================================================
// THEMES
// ===========================================================

webmasterRouter.get('/themes', async (req: Request, res: Response) => {
  let themes = await prisma.themes.findMany();
  if (themes.length === 0) {
    // Seed con IDs de MySQL
    await prisma.themes.createMany({
      data: [
        { name: 'Biosäni Original', slug: 'biosani-original', primary_color: '#2563eb', secondary_color: '#1e293b', accent_color: '#3b82f6', border_radius: '0.75rem', is_active: true },
        { name: 'Magnífica Gen', slug: 'biosani-modern', primary_color: '#06b6d4', secondary_color: '#0f172a', accent_color: '#22d3ee', border_radius: '2.5rem', is_active: false },
      ],
    });
    themes = await prisma.themes.findMany();
  }
  return res.json(themes);
});

webmasterRouter.get('/themes/active', async (req: Request, res: Response) => {
  const theme = await prisma.themes.findFirst({ where: { is_active: true } }) ?? await prisma.themes.findFirst();
  return res.json(theme);
});

webmasterRouter.post('/themes', authenticate, requirePermission('config:theme'), async (req: Request, res: Response) => {
  const theme = await prisma.themes.create({ data: req.body });
  return res.status(201).json(theme);
});

webmasterRouter.put('/themes/:id', authenticate, requirePermission('config:theme'), async (req: Request, res: Response) => {
  if (req.body.is_active) {
    await prisma.themes.updateMany({ where: { id: { not: Number(req.params.id) } }, data: { is_active: false } });
  }
  const theme = await prisma.themes.update({ where: { id: Number(req.params.id) }, data: req.body });
  return res.json(theme);
});

webmasterRouter.delete('/themes/:id', authenticate, requirePermission('config:theme'), async (req: Request, res: Response) => {
  await prisma.themes.delete({ where: { id: Number(req.params.id) } });
  return res.json({ message: 'Theme eliminado' });
});

// ===========================================================
// SOCIAL LINKS
// ===========================================================

webmasterRouter.get('/social-links', async (req: Request, res: Response) => {
  let links = await prisma.social_links.findMany({ orderBy: { sort_order: 'asc' } });
  if (links.length === 0) {
    await prisma.social_links.createMany({
      data: [
        { name: 'Facebook', url: 'https://facebook.com', icon_name: 'facebook', sort_order: 0 },
        { name: 'Instagram', url: 'https://instagram.com', icon_name: 'instagram', sort_order: 1 },
        { name: 'WhatsApp', url: 'https://wa.me/52', icon_name: 'whatsapp', sort_order: 2 },
      ],
    });
    links = await prisma.social_links.findMany({ orderBy: { sort_order: 'asc' } });
  }
  return res.json(links);
});

webmasterRouter.post('/social-links', authenticate, requirePermission('config:site'), async (req: Request, res: Response) => {
  const link = await prisma.social_links.create({ data: req.body });
  return res.status(201).json(link);
});

webmasterRouter.put('/social-links/:id', authenticate, requirePermission('config:site'), async (req: Request, res: Response) => {
  const link = await prisma.social_links.update({ where: { id: Number(req.params.id) }, data: req.body });
  return res.json(link);
});

webmasterRouter.delete('/social-links/:id', authenticate, requirePermission('config:site'), async (req: Request, res: Response) => {
  await prisma.social_links.delete({ where: { id: Number(req.params.id) } });
  return res.json({ message: 'Red social eliminada' });
});

// ===========================================================
// SITE CONFIG
// ===========================================================

webmasterRouter.get('/site-config', async (req: Request, res: Response) => {
  const cached = cache.get('site_config');
  if (cached) return res.json(cached);

  try {
    let config = await prisma.site_config.findFirst();
    if (!config) {
      config = await prisma.site_config.create({
        data: {
          site_name: 'Biosäni',
          seo_title: 'Biosäni | Líderes en Material Dental y Médico',
          seo_description: 'Distribución de material médico y dental de alta precisión.',
          seo_keywords: 'dental, medico, salud, biosani',
        },
      });
    }
    cache.set('site_config', config);
    return res.json(config);
  } catch (err: any) {
    console.error('⚠️ Error al cargar site_config (posible columna faltante):', err.message);
    // Fallback manual para evitar que la API truene
    const fallbackConfig = {
      id: 1,
      site_name: 'Biosäni (Modo Resiliencia)',
      seo_title: 'Biosäni | Material Dental',
      tax_rate: 16.00,
      currency_code: 'MXN',
      currency_symbol: '$'
    };
    return res.json(fallbackConfig);
  }
});

webmasterRouter.put('/site-config', authenticate, requirePermission('config:site'), async (req: Request, res: Response) => {
  let config = await prisma.site_config.findFirst();
  if (!config) {
    config = await prisma.site_config.create({ data: req.body });
  } else {
    config = await prisma.site_config.update({ where: { id: config.id }, data: req.body });
  }

  cache.del('site_config');

  createNotification({
    title: 'Ajuste de Diseño (SEO/Sitio)',
    message: `El usuario ${req.user?.full_name || req.user?.email} actualizó la configuración general o SEO del sitio.`,
    type: 'Cambio de Diseño',
    link: '/admin/theme'
  });

  return res.json(config);
});

// ===========================================================
// PAYMENT CONFIG
// ===========================================================

webmasterRouter.get('/payment-config', authenticate, requirePermission('config:payments'), async (req: Request, res: Response) => {
  const configs = await prisma.payment_config.findMany();
  return res.json(configs);
});

webmasterRouter.post('/payment-config', authenticate, requirePermission('config:payments'), async (req: Request, res: Response) => {
  const { provider_name, ...rest } = req.body;
  const config = await prisma.payment_config.create({
    data: { ...rest, provider: provider_name || 'mercadopago' }
  });
  return res.status(201).json(config);
});

webmasterRouter.put('/payment-config/:id', authenticate, requirePermission('config:payments'), async (req: Request, res: Response) => {
  const { provider_name, ...rest } = req.body;
  const updated = await prisma.payment_config.update({
    where: { id: Number(req.params.id) },
    data: { ...rest, provider: provider_name }
  });

  createNotification({
    title: '⚠️ Seguridad: Pasarela de Pagos',
    message: `¡Atención! ${req.user?.full_name || req.user?.email} modificó las credenciales de pago (${updated.provider}).`,
    type: 'Seguridad de Pagos',
    link: '/admin/metodos-pago'
  });

  return res.json(updated);
});

webmasterRouter.put('/payment-config/:id/toggle-sandbox', authenticate, requirePermission('config:payments'), async (req: Request, res: Response) => {
  const config = await prisma.payment_config.findUnique({ where: { id: Number(req.params.id) } });
  if (!config) return res.status(404).json({ detail: 'Configuración no encontrada' });
  const updated = await prisma.payment_config.update({
    where: { id: config.id },
    data: { is_sandbox: !config.is_sandbox }
  });
  return res.json(updated);
});

webmasterRouter.put('/payment-config/:id/toggle-active', authenticate, requirePermission('config:payments'), async (req: Request, res: Response) => {
  const config = await prisma.payment_config.findUnique({ where: { id: Number(req.params.id) } });
  if (!config) return res.status(404).json({ detail: 'Configuración no encontrada' });
  const updated = await prisma.payment_config.update({
    where: { id: config.id },
    data: { is_active: !config.is_active }
  });
  return res.json(updated);
});

webmasterRouter.delete('/payment-config/:id', authenticate, requirePermission('config:payments'), async (req: Request, res: Response) => {
  await prisma.payment_config.delete({ where: { id: Number(req.params.id) } });
  return res.json({ message: 'Configuración eliminada' });
});

// ===========================================================
// EMAIL CONFIG (Credenciales SMTP)
// ===========================================================

webmasterRouter.get('/email-config', authenticate, requirePermission('config:smtp'), async (req: Request, res: Response) => {
  const creds = await prisma.email_credentials.findMany();
  return res.json(creds);
});

webmasterRouter.post('/email-config', authenticate, requirePermission('config:smtp'), async (req: Request, res: Response) => {
  if (req.body.is_active) {
    await prisma.email_credentials.updateMany({ data: { is_active: false } });
  }
  const cred = await prisma.email_credentials.create({ data: req.body });
  return res.status(201).json(cred);
});

webmasterRouter.put('/email-config/:id', authenticate, requirePermission('config:smtp'), async (req: Request, res: Response) => {
  if (req.body.is_active) {
    await prisma.email_credentials.updateMany({ where: { id: { not: Number(req.params.id) } }, data: { is_active: false } });
  }
  const cred = await prisma.email_credentials.update({ where: { id: Number(req.params.id) }, data: req.body });

  createNotification({
    title: 'Ajuste de Correo (SMTP)',
    message: `${req.user?.full_name || req.user?.email} actualizó las credenciales del servidor de correos.`,
    type: 'Ajuste de SMTP',
    link: '/admin/credenciales'
  });

  return res.json(cred);
});

webmasterRouter.delete('/email-config/:id', authenticate, requirePermission('config:smtp'), async (req: Request, res: Response) => {
  await prisma.email_credentials.delete({ where: { id: Number(req.params.id) } });
  return res.json({ message: 'Credencial eliminada' });
});

// TEST SMTP PREVIEW
webmasterRouter.get('/email-config/test-preview/:id', authenticate, requirePermission('config:smtp'), async (req: Request, res: Response) => {
  const cred = await prisma.email_credentials.findUnique({ where: { id: Number(req.params.id) } });
  if (!cred) return res.status(404).json({ detail: 'Credenciales no encontradas' });

  const testHtml = `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <style>
        body { font-family: sans-serif; background: #f4f6f9; padding: 40px; }
        .card { max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.1); border: 1px solid #e2e8f0; }
        .header { background: #1a1a2e; color: white; padding: 30px; text-align: center; }
        .body { padding: 40px; color: #334155; line-height: 1.6; }
        .btn { display: inline-block; padding: 12px 24px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; margin-top: 20px; }
        .footer { background: #f8fafc; padding: 20px; text-align: center; color: #94a3b8; font-size: 12px; border-top: 1px solid #f1f5f9; }
        .sandbox-ribbon { background: #fef3c7; color: #92400e; padding: 8px; text-align: center; font-size: 12px; font-weight: bold; border-bottom: 1px solid #fde68a; }
      </style>
    </head>
    <body>
      <div class="card">
        ${cred.is_sandbox ? '<div class="sandbox-ribbon">MODO SANDBOX ACTIVADO - VISTA PREVIA SIN ENVÍO</div>' : ''}
        <div class="header">
          <h1>🦷 BioSäni</h1>
        </div>
        <div class="body">
          <h2 style="color: #1e293b;">¡Conexión Exitosa!</h2>
          <p>Hola <strong>Admin</strong>, este es un correo de prueba generado desde el panel de control hub.</p>
          <p>Si estás viendo este mensaje en una nueva pestaña, el sistema de previsualización HTML está funcionando correctamente.</p>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0; font-size: 13px; color: #64748b;"><strong>Servidor Configurado:</strong> ${cred.smtp_server}:${cred.smtp_port}</p>
            <p style="margin: 0; font-size: 13px; color: #64748b;"><strong>Remitente:</strong> ${cred.sender_name} &lt;${cred.sender_email}&gt;</p>
          </div>
          <a href="#" class="btn">Botón de Prueba</a>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} BioSäni - Equipamiento Médico y Dental</p>
        </div>
      </div>
    </body>
    </html>
  `;

  // Si no es sandbox, intentar enviar realmente
  if (!cred.is_sandbox) {
    try {
      const transportConfig: any = {
        host: cred.smtp_server,
        port: cred.smtp_port,
        secure: cred.smtp_port === 465,
        auth: {
          user: cred.smtp_username,
          pass: cred.smtp_password,
        },
      };
      const transporter = nodemailer.createTransport(transportConfig);
      await transporter.sendMail({
        from: `"${cred.sender_name}" <${cred.sender_email}>`,
        to: req.user!.email,
        subject: 'Biosäni - Prueba de Conexión SMTP',
        html: testHtml,
      });
    } catch (err: any) {
      console.warn('Real SMTP send failed during preview:', err.message);
    }
  }

  // Retornar HTML directo para el window.open del front
  res.setHeader('Content-Type', 'text/html');
  return res.send(testHtml);
});

// ===========================================================
// MEDIA & CAROUSEL
// ===========================================================

webmasterRouter.get('/media/logo', async (req: Request, res: Response) => {
  const logo = await prisma.media.findFirst({ where: { type: 'logo', is_active: true } });
  if (!logo) return res.status(404).json({ detail: 'Logo not found' });
  return res.json(logo);
});

webmasterRouter.get('/media/carousel', async (req: Request, res: Response) => {
  const items = await prisma.media.findMany({ where: { type: 'carousel', is_active: true }, orderBy: { position: 'asc' } });
  return res.json(items);
});

webmasterRouter.get('/media/carousel/all', authenticate, requirePermission('config:banners'), async (req: Request, res: Response) => {
  const items = await prisma.media.findMany({ where: { type: 'carousel' }, orderBy: { position: 'asc' } });
  return res.json(items);
});

webmasterRouter.post('/media/carousel', authenticate, requirePermission('config:banners'), async (req: Request, res: Response) => {
  const maxPos = await prisma.media.count({ where: { type: 'carousel' } });
  const item = await prisma.media.create({
    data: {
      ...req.body,
      type: 'carousel',
      position: req.body.position ?? maxPos,
      is_active: req.body.is_active ?? true
    }
  });
  return res.status(201).json(item);
});

webmasterRouter.put('/media/carousel/reorder', authenticate, requirePermission('config:banners'), async (req: Request, res: Response) => {
  const { order } = req.body; // Array de IDs
  for (let i = 0; i < order.length; i++) {
    await prisma.media.update({ where: { id: order[i] }, data: { position: i } });
  }
  const items = await prisma.media.findMany({ where: { type: 'carousel' }, orderBy: { position: 'asc' } });
  return res.json(items);
});

webmasterRouter.put('/media/carousel/:id', authenticate, requirePermission('config:banners'), async (req: Request, res: Response) => {
  const item = await prisma.media.update({ where: { id: Number(req.params.id) }, data: req.body });

  createNotification({
    title: 'Banner Actualizado',
    message: `Se ha modificado una imagen del carrusel principal por ${req.user?.full_name || req.user?.email}.`,
    type: 'Cambio de Banner',
    link: '/admin/carrusel'
  });

  return res.json(item);
});

webmasterRouter.delete('/media/carousel/:id', authenticate, requirePermission('config:banners'), async (req: Request, res: Response) => {
  await prisma.media.delete({ where: { id: Number(req.params.id) } });
  return res.json({ message: 'Item de carrusel eliminado' });
});
