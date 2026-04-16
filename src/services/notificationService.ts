import prisma from '../lib/prisma';

export async function createNotification(data: {
  title: string;
  message: string;
  type: string; // Debe coincidir con notification_configs.notification_type
  userId?: number;
  targetRole?: string;
  link?: string;
}) {
  try {
    // 1. Crear en DB
    await prisma.notifications.create({
      data: {
        title: data.title,
        message: data.message,
        type: data.type,
        user_id: data.userId || null,
        target_role: data.targetRole || null,
        link: data.link || null,
      }
    });

    // 2. En el futuro aquí se puede emitir vía WebSocket
    // console.log(`[NOTIFICACION] Creada: ${data.title} (${data.type})`);
  } catch (err) {
    console.error('[NOTIFICACION] Error al crear:', err);
  }
}
