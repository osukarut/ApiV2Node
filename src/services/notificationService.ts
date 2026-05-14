import prisma from '../lib/prisma';
import { getIo } from '../lib/websocket';

export async function createNotification(data: {
  title: string;
  message: string;
  type: string; 
  userId?: number;
  targetRole?: string;
  link?: string;
}) {
  try {
    const io = getIo();

    // 1. DETERMINAR SI EL DESTINATARIO TIENE PERMISO (Gobernabilidad)
    // Buscamos el rol del destinatario (si es userId) o los roles configurados
    
    if (data.userId) {
      // Caso: Notificación personal a un usuario específico
      const user = await prisma.users.findUnique({ where: { id: data.userId }, include: { role_rel: true } });
      if (!user) return;

      const roleName = user.role_rel.name;

      // Verificamos si el rol de este usuario tiene activado este tipo de notificación
      const config = await prisma.notification_configs.findFirst({
        where: {
          role: roleName,
          notification_type: data.type,
          is_enabled: true
        }
      });

      // Si no tiene el interruptor encendido para su rol, NO se le envía nada.
      if (!config) {
        console.log(`[NOTIF] El usuario ${data.userId} (Rol: ${roleName}) tiene desactivada la notif tipo '${data.type}'.`);
        return;
      }

      // Procedemos a crear la notificación personal
      await prisma.notifications.create({
        data: {
          title: data.title,
          message: data.message,
          type: data.type,
          user_id: data.userId,
          link: data.link || null,
        }
      });

      if (io) {
        io.emit(`notification_user_${data.userId}`, { 
            title: data.title, 
            message: data.message, 
            link: data.link 
        });
      }
      return;
    }

    // 2. CASO: NOTIFICACIÓN POR ROLES (Alertas de Sistema / Staff)
    const configs = await prisma.notification_configs.findMany({
      where: {
        notification_type: data.type,
        is_enabled: true
      }
    });

    if (configs.length === 0 && !data.targetRole) return;

    const rolesToNotify = configs.map(c => c.role);
    if (data.targetRole && !rolesToNotify.includes(data.targetRole)) {
      rolesToNotify.push(data.targetRole);
    }

    for (const role of rolesToNotify) {
      await prisma.notifications.create({
        data: {
          title: data.title,
          message: data.message,
          type: data.type,
          target_role: role,
          link: data.link || null,
        }
      });

      if (io) {
        // Emitir a los sockets escuchando este rol
        io.emit(`notification_role_${role}`, {
          title: data.title,
          message: data.message,
          type: data.type,
          link: data.link
        });
      }
    }

  } catch (err) {
    console.error('[NOTIFICACION] Error de Gobernabilidad:', err);
  }
}
