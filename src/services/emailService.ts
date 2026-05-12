import nodemailer from 'nodemailer';
import prisma from '../lib/prisma';

// ─── HELPER: URL base del frontend (resuelve env o DB) ──────────
const getSiteUrl = () => process.env.FRONTEND_URL || 'https://tiendaenlineabiosani.com';

// ─── HELPER: Nombre del sitio (leído de site_config con fallback) ─
let _cachedSiteName: string | null = null;
async function getSiteName(): Promise<string> {
  if (_cachedSiteName) return _cachedSiteName;
  try {
    const cfg = await prisma.site_config.findFirst({ select: { site_name: true } });
    _cachedSiteName = cfg?.site_name || process.env.SITE_NAME || 'BioSäni';
    // Cache por 10 min para no golpear la DB en cada correo
    setTimeout(() => { _cachedSiteName = null; }, 10 * 60 * 1000);
    return _cachedSiteName;
  } catch {
    return process.env.SITE_NAME || 'BioSäni';
  }
}


/**
 * Helper para renderizar variables en el template (Ej: {{full_name}} -> Juan Perez)
 */
function renderContent(template: string, context: Record<string, any>): string {
  let rendered = template;
  for (const [key, value] of Object.entries(context)) {
    const regex = new RegExp(`{{${key}}}`, 'g');
    rendered = rendered.replace(regex, String(value || ''));
  }
  return rendered;
}

/**
 * Obtiene la plantilla de la DB o retorna un fallback hardcodeado
 */
async function getCompiledTemplate(slug: string, context: Record<string, any>, defaultContent: string): Promise<{subject: string, html: string}> {
  try {
    const dbTemplate = await prisma.email_templates.findUnique({
      where: { slug }
    });

    if (dbTemplate && dbTemplate.is_active) {
      return {
        subject: renderContent(dbTemplate.subject, context),
        html: renderContent(dbTemplate.body_html, context)
      };
    }
  } catch (e) {
    console.warn(`[SMTP] No se pudo cargar template ${slug} de DB, usando fallback.`);
  }

  // Fallback con branding dinámico desde DB
  const siteName = await getSiteName();
  return {
    subject: context.subject || `Notificación ${siteName}`,
    html: baseTemplate(renderContent(defaultContent, context), siteName)
  };
}

/**
 * Obtiene la configuración SMTP activa
 */
async function getTransporter() {
  const activeCreds = await prisma.email_credentials.findFirst({
    where: { is_active: true }
  });

  if (activeCreds) {
    return {
      transporter: nodemailer.createTransport({
        host: activeCreds.smtp_server || activeCreds.smtp_host || '',
        port: Number(activeCreds.smtp_port || 587),
        secure: Number(activeCreds.smtp_port) === 465,
        auth: {
          user: activeCreds.smtp_username || activeCreds.smtp_user || '',
          pass: activeCreds.smtp_password || activeCreds.smtp_pass || '',
        },
      }),
      fromEmail: `"${activeCreds.sender_name || 'BioSäni'}" <${activeCreds.sender_email || 'noreply@biosani.mx'}>`
    };
  }

  return {
    transporter: nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_PORT === '465',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    }),
    fromEmail: `"${process.env.EMAIL_FROM_NAME || 'BioSäni'}" <${process.env.EMAIL_FROM || 'noreply@biosani.mx'}>`
  };
}

export async function sendEmail(to: string, subject: string, html: string) {
  try {
    const { transporter, fromEmail } = await getTransporter();
    await transporter.sendMail({ from: fromEmail, to, subject, html });
  } catch (err: any) {
    console.error(`[SMTP ERROR] Falló envío a ${to}:`, err.message);
    await prisma.transaction_logs.create({
      data: {
        level: 'error',
        module: 'SMTP',
        message: `Error enviando correo a ${to}: ${err.message}`,
        payload: JSON.stringify({ subject })
      }
    }).catch(() => {});
  }
}

function baseTemplate(content: string, siteName: string = 'BioSäni'): string {
  return `
  <!DOCTYPE html>
  <html lang="es">
  <head>
    <meta charset="UTF-8">
    <style>
      body { font-family: -apple-system, sans-serif; background: #f1f5f9; margin: 0; padding: 0; }
      .main { width: 100%; max-width: 600px; margin: 40px auto; background: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 15px rgba(0,0,0,0.1); }
      .head { background: #0c4e8b; padding: 40px; text-align: center; color: white; }
      .body { padding: 40px; color: #374151; line-height: 1.6; }
      .footer { background: #f3f4f6; padding: 20px; text-align: center; color: #6b7280; font-size: 11px; }
      .btn { display: inline-block; padding: 12px 24px; background: #0c4e8b; color: #ffffff !important; text-decoration: none; border-radius: 8px; font-weight: bold; margin: 20px 0; }
    </style>
  </head>
  <body>
    <div class="main">
      <div class="head"><h1>${siteName.toUpperCase()}</h1></div>
      <div class="body">${content}</div>
      <div class="footer"><p>© ${new Date().getFullYear()} ${siteName} Equipamiento Médico</p></div>
    </div>
  </body>
  </html>
  `;
}

// ─── EXPORTS SINCRONIZADOS CON DB ───────────────────────────

export async function sendWelcomeEmail(to: string, name: string) {
  const context = { full_name: name, site_url: getSiteUrl(), subject: '¡Bienvenido a la comunidad Biosäni!' };
  const defaultHtml = `
    <h2>¡Hola, {{full_name}}!</h2>
    <p>Es un placer recibirte en la familia Biosäni. Estamos comprometidos con brindarte la mejor calidad.</p>
    <a href="{{site_url}}/login\" class=\"btn\">Acceder a mi Cuenta</a>
  `;
  const { subject, html } = await getCompiledTemplate('welcome-email', context, defaultHtml);
  // Fire and forget (no await)
  sendEmail(to, subject, html).catch(console.error);
}

export async function sendOrderConfirmationEmail(to: string, name: string, reference: string, items: any[], total: number, mpInitPoint?: string) {
  const context = { full_name: name, order_id: reference, total_amount: `$${total.toFixed(2)}`, site_url: getSiteUrl(), subject: `¡Pedido Confirmado! #${reference} - Biosäni` };
  const defaultHtml = `
    <h2>¡Gracias por tu compra!</h2>
    <p>Hola {{full_name}}, tu orden #{{order_id}} ha sido procesada con éxito.</p>
    <p>Total: <strong>{{total_amount}}</strong></p>
    ${mpInitPoint ? `<a href="${mpInitPoint}" class="btn">Pagar Ahora</a>` : ''}
  `;
  const { subject, html } = await getCompiledTemplate('order-confirmation', context, defaultHtml);
  sendEmail(to, subject, html).catch(console.error);
}

export async function sendPaymentConfirmedEmail(to: string, name: string, reference: string, total: number) {
  const context = { full_name: name, order_id: reference, total_amount: `$${total.toFixed(2)}`, site_url: getSiteUrl(), subject: `Pago Acreditado #${reference}` };
  const defaultHtml = `
    <h2>¡Pago Confirmado! ✅</h2>
    <p>Buenas noticias {{full_name}}, tu pago por la orden #{{order_id}} ha sido aprobado.</p>
  `;
  // Usamos order-confirmation como slug si no tienes uno específico para pago, 
  // pero buscaremos payment-confirmed por si lo creas después.
  const { subject, html } = await getCompiledTemplate('payment-confirmed', context, defaultHtml);
  sendEmail(to, subject, html).catch(console.error);
}

export async function sendOrderCancelledEmail(to: string, name: string, reference: string, reason: string = 'falta de pago') {
  const context = { full_name: name, order_id: reference, reason, site_url: getSiteUrl(), subject: `Pedido Cancelado #${reference}` };
  const defaultHtml = `
    <h2>Orden Cancelada</h2>
    <p>Hola {{full_name}}, tu orden #{{order_id}} ha sido cancelada por: {{reason}}.</p>
  `;
  const { subject, html } = await getCompiledTemplate('order-cancelled-auto', context, defaultHtml);
  sendEmail(to, subject, html).catch(console.error);
}

export async function sendShipmentUpdateEmail(to: string, name: string, reference: string, status: string, trackingCode?: string, carrier?: string) {
  const context = { 
    full_name: name, 
    order_id: reference, 
    tracking_number: trackingCode, 
    courier_name: carrier,
    tracking_link: `${getSiteUrl()}/profile`,
    site_url: getSiteUrl(),
    subject: `¡Tu pedido Biosäni va en camino! 🚚 #${reference}` 
  };
  const defaultHtml = `
    <h2>¡Tu paquete ha sido enviado!</h2>
    <p>Orden #{{order_id}} va en camino.</p>
    <p>Guía: {{tracking_number}} - Courier: {{courier_name}}</p>
  `;
  const { subject, html } = await getCompiledTemplate('order-shipped', context, defaultHtml);
  sendEmail(to, subject, html).catch(console.error);
}

export async function sendPasswordResetEmail(to: string, name: string, code: string) {
  const context = { full_name: name, code, subject: 'Instrucciones para restablecer tu acceso a Biosäni' };
  const defaultHtml = `
    <h2 style="color: #0f172a; margin-top: 0;">Restablecer Contraseña 🔐</h2>
    <p>Hola <strong>{{full_name}}</strong>, recibimos una solicitud para cambiar tu contraseña.</p>
    <div style="background: #f8fafc; padding: 30px; text-align: center; border-radius: 16px; border: 2px dashed #e2e8f0; margin: 20px 0;">
      <span style="font-size: 32px; font-weight: 900; letter-spacing: 10px; color: #0c4e8b;">{{code}}</span>
    </div>
    <p>Si no fuiste tú quien solicitó este cambio, puedes ignorar este correo de forma segura.</p>
  `;
  const { subject, html } = await getCompiledTemplate('password-reset', context, defaultHtml);
  sendEmail(to, subject, html).catch(console.error);
}

export async function sendEmailVerification(to: string, name: string, code: string) {
  const context = { full_name: name, code, subject: '{{code}} es tu código de acceso para Biosäni' };
  const defaultHtml = `
    <h2>Verifica tu identidad</h2>
    <p>Tu código de seguridad es: <strong style="font-size: 24px;">{{code}}</strong></p>
  `;
  const { subject, html } = await getCompiledTemplate('verification-code', context, defaultHtml);
  sendEmail(to, subject, html).catch(console.error);
}
