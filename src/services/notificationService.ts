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

    // 2. Emitir vía Socket.io (Tiempo Real)
    const { io } = require('../server');
    if (io) {
      io.emit('notification', {
        title: data.title,
        message: data.message,
        type: data.type,
        user_id: data.userId,
        target_role: data.targetRole,
        link: data.link
      });
    }
  } catch (err) {
    console.error('[NOTIFICACION] Error al crear:', err);
  }
}
