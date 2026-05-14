import { Server as SocketIOServer } from 'socket.io';

// ─── Registro compartido de Socket.IO (rompe dependencia circular) ───
let _io: SocketIOServer | null = null;

/**
 * Registra la instancia global de Socket.io para ser usada en servicios.
 */
export function setIo(io: SocketIOServer) {
  _io = io;
}

/**
 * Recupera la instancia de Socket.io (usada principalmente por el NotificationService).
 */
export function getIo(): SocketIOServer | null {
  return _io;
}
