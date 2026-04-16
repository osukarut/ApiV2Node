import nodemailer from 'nodemailer';

// ─── Configurar Transporter ───────────────────────────────────
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASSWORD,
  },
});

const FROM = `"${process.env.EMAIL_FROM_NAME || 'Biosani'}" <${process.env.EMAIL_FROM || 'noreply@tiendaenlineabiosani.com'}>`;

// ─── Función base de envío ────────────────────────────────────
async function sendEmail(to: string, subject: string, html: string) {
  try {
    await transporter.sendMail({ from: FROM, to, subject, html });
    // console.log(`[EMAIL] Enviado a ${to}: ${subject}`);
  } catch (err: any) {
    console.error(`[EMAIL] Error al enviar a ${to}:`, err.message);
  }
}

// ─── Plantilla Base HTML ──────────────────────────────────────
function baseTemplate(content: string): string {
  return `
  <!DOCTYPE html>
  <html lang="es">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
      body { font-family: 'Segoe UI', Arial, sans-serif; background: #f4f6f9; margin: 0; padding: 0; }
      .wrapper { max-width: 600px; margin: 30px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); }
      .header { background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); padding: 32px; text-align: center; }
      .header img { height: 50px; }
      .header h1 { color: #ffffff; font-size: 22px; margin: 12px 0 0; letter-spacing: 1px; }
      .body { padding: 32px; color: #333333; }
      .body h2 { color: #1a1a2e; font-size: 20px; margin-bottom: 8px; }
      .body p { line-height: 1.7; color: #555555; }
      .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 600; }
      .badge-green  { background: #d1fae5; color: #065f46; }
      .badge-red    { background: #fee2e2; color: #991b1b; }
      .badge-blue   { background: #dbeafe; color: #1e40af; }
      .badge-yellow { background: #fef3c7; color: #92400e; }
      .btn { display: inline-block; margin: 20px 0; padding: 14px 28px; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff !important; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px; }
      .detail-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin: 20px 0; }
      .detail-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #e2e8f0; }
      .detail-row:last-child { border-bottom: none; font-weight: 700; }
      .footer { background: #f8fafc; padding: 20px; text-align: center; color: #9ca3af; font-size: 12px; border-top: 1px solid #e5e7eb; }
    </style>
  </head>
  <body>
    <div class="wrapper">
      <div class="header">
        <h1>🦷 BioSäni</h1>
      </div>
      <div class="body">
        ${content}
      </div>
      <div class="footer">
        <p>© ${new Date().getFullYear()} BioSäni - Equipamiento Médico y Dental</p>
        <p>Este correo fue generado automáticamente, por favor no respondas a este mensaje.</p>
      </div>
    </div>
  </body>
  </html>
  `;
}

// ─── 1. Correo de Bienvenida ──────────────────────────────────
export async function sendWelcomeEmail(to: string, name: string) {
  const content = `
    <h2>¡Bienvenido a BioSäni, ${name}! 🎉</h2>
    <p>Tu cuenta ha sido creada exitosamente. Ya puedes explorar nuestro catálogo de equipamiento médico y dental de alta calidad.</p>
    <a href="https://tiendaenlineabiosani.com/shop" class="btn">Explorar Catálogo</a>
    <p>Si tienes alguna pregunta, no dudes en contactarnos.</p>
  `;
  await sendEmail(to, '¡Bienvenido a BioSäni!', baseTemplate(content));
}

// ─── 2. Confirmación de Pedido ────────────────────────────────
export async function sendOrderConfirmationEmail(
  to: string,
  name: string,
  reference: string,
  items: { name: string; quantity: number; unit_price: number }[],
  total: number,
  mpInitPoint?: string
) {
  const itemRows = items.map(i => `
    <div class="detail-row">
      <span>${i.name} x${i.quantity}</span>
      <span>$${(i.unit_price * i.quantity).toFixed(2)} MXN</span>
    </div>
  `).join('');

  const content = `
    <h2>¡Tu pedido ha sido recibido! 📦</h2>
    <p>Hola <strong>${name}</strong>, hemos recibido tu pedido correctamente.</p>
    <span class="badge badge-yellow">⏳ Pendiente de Pago</span>
    <div class="detail-box">
      <div class="detail-row"><span><strong>Referencia</strong></span><span>#${reference}</span></div>
      ${itemRows}
      <div class="detail-row"><span><strong>Total</strong></span><span>$${total.toFixed(2)} MXN</span></div>
    </div>
    <p>⚠️ <strong>Importante:</strong> Tu pedido se reservará por <strong>48 horas</strong>. Si no se completa el pago en ese tiempo, será cancelado automáticamente y el stock liberado.</p>
    ${mpInitPoint ? `<a href="${mpInitPoint}" class="btn">Completar Pago con Mercado Pago</a>` : ''}
  `;
  await sendEmail(to, `BioSäni - Pedido recibido #${reference}`, baseTemplate(content));
}

// ─── 3. Pago Confirmado ───────────────────────────────────────
export async function sendPaymentConfirmedEmail(to: string, name: string, reference: string, total: number) {
  const content = `
    <h2>¡Pago confirmado! ✅</h2>
    <p>Hola <strong>${name}</strong>, hemos confirmado el pago de tu pedido.</p>
    <span class="badge badge-green">✅ Pago Aprobado</span>
    <div class="detail-box">
      <div class="detail-row"><span><strong>Referencia</strong></span><span>#${reference}</span></div>
      <div class="detail-row"><span><strong>Total pagado</strong></span><span>$${total.toFixed(2)} MXN</span></div>
    </div>
    <p>Nuestro equipo está preparando tu pedido. Te notificaremos cuando esté en camino.</p>
    <a href="https://tiendaenlineabiosani.com/profile" class="btn">Ver Mis Pedidos</a>
  `;
  await sendEmail(to, `BioSäni - ¡Pago confirmado! #${reference}`, baseTemplate(content));
}

// ─── 4. Pedido Cancelado (Auto-cancelación 48h) ───────────────
export async function sendOrderCancelledEmail(to: string, name: string, reference: string, reason: string = 'falta de pago') {
  const content = `
    <h2>Pedido cancelado ❌</h2>
    <p>Hola <strong>${name}</strong>, lamentamos informarte que tu pedido ha sido cancelado.</p>
    <span class="badge badge-red">❌ Cancelado</span>
    <div class="detail-box">
      <div class="detail-row"><span><strong>Referencia</strong></span><span>#${reference}</span></div>
      <div class="detail-row"><span><strong>Motivo</strong></span><span>${reason}</span></div>
    </div>
    <p>El stock de los productos ha sido liberado. Si deseas, puedes realizar un nuevo pedido.</p>
    <a href="https://tiendaenlineabiosani.com/shop" class="btn">Volver a la Tienda</a>
  `;
  await sendEmail(to, `BioSäni - Pedido cancelado #${reference}`, baseTemplate(content));
}

// ─── 5. Actualización de Envío ────────────────────────────────
export async function sendShipmentUpdateEmail(
  to: string,
  name: string,
  reference: string,
  status: string,
  trackingCode?: string,
  carrier?: string
) {
  const statusLabels: Record<string, { label: string; badge: string; icon: string }> = {
    PROCESSING:       { label: 'En preparación',    badge: 'badge-yellow', icon: '📦' },
    IN_TRANSIT:       { label: 'En camino',          badge: 'badge-blue',   icon: '🚚' },
    OUT_FOR_DELIVERY: { label: 'En reparto',         badge: 'badge-blue',   icon: '🏠' },
    DELIVERED:        { label: 'Entregado',          badge: 'badge-green',  icon: '✅' },
    FAILED:           { label: 'Entrega fallida',    badge: 'badge-red',    icon: '❌' },
  };
  const info = statusLabels[status] || { label: status, badge: 'badge-blue', icon: '📬' };

  const content = `
    <h2>Actualización de tu envío ${info.icon}</h2>
    <p>Hola <strong>${name}</strong>, el estado de tu envío ha cambiado.</p>
    <span class="badge ${info.badge}">${info.icon} ${info.label}</span>
    <div class="detail-box">
      <div class="detail-row"><span><strong>Pedido</strong></span><span>#${reference}</span></div>
      ${trackingCode ? `<div class="detail-row"><span><strong>Código de rastreo</strong></span><span>${trackingCode}</span></div>` : ''}
      ${carrier ? `<div class="detail-row"><span><strong>Paquetería</strong></span><span>${carrier}</span></div>` : ''}
    </div>
    <a href="https://tiendaenlineabiosani.com/profile" class="btn">Ver Estado de mi Pedido</a>
  `;
  await sendEmail(to, `BioSäni - Actualización de envío #${reference}`, baseTemplate(content));
}

// ─── 6. Verificación de Correo ────────────────────────────────
export async function sendEmailVerification(to: string, name: string, token: string) {
  const verifyUrl = `https://tiendaenlineabiosani.com/verify-email?token=${token}`;
  const content = `
    <h2>Verifica tu correo electrónico 📧</h2>
    <p>Hola <strong>${name}</strong>, haz clic en el botón para verificar tu correo.</p>
    <a href="${verifyUrl}" class="btn">Verificar Correo</a>
    <p style="color: #9ca3af; font-size: 13px;">Este enlace expira en 24 horas. Si no creaste una cuenta, ignora este correo.</p>
  `;
  await sendEmail(to, 'BioSäni - Verifica tu correo', baseTemplate(content));
}
