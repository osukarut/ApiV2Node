import { WebSocket, WebSocketServer } from 'ws';
import { Server } from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';

interface AuthenticatedSocket extends WebSocket {
  user?: any;
}

// ─── Registro compartido de Socket.IO (rompe dependencia circular) ───
let _io: SocketIOServer | null = null;

export function setIo(io: SocketIOServer) {
  _io = io;
}

export function getIo(): SocketIOServer | null {
  return _io;
}

class WebSocketManager {
  private wss: WebSocketServer | null = null;
  private clients: Map<number, AuthenticatedSocket[]> = new Map();

  init(server: Server) {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url || '', `http://${request.headers.host}`);
      if (url.pathname.startsWith('/api/v1/notifications/ws')) {
        const token = url.searchParams.get('token');
        if (!token) {
          console.warn('[WS] Upgrade rechazado: No token provided');
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        try {
          const decoded: any = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
          this.wss?.handleUpgrade(request, socket, head, (ws) => {
            (ws as AuthenticatedSocket).user = decoded;
            this.wss?.emit('connection', ws, request);
          });
        } catch (err: any) {
          console.error('[WS] JWT Verify Error:', err.message);
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
        }
      } else {
        console.warn(`[WS] Pathname no reconocido abortado: ${url.pathname}`);
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws: AuthenticatedSocket) => {
      const userId = ws.user?.id;
      if (userId) {
        const userSockets = this.clients.get(userId) || [];
        this.clients.set(userId, [...userSockets, ws]);
      }

      ws.on('close', () => {
        if (userId) {
          const userSockets = this.clients.get(userId) || [];
          this.clients.set(userId, userSockets.filter(s => s !== ws));
        }
      });
    });
  }

  sendToUser(userId: number, data: any) {
    const sockets = this.clients.get(userId) || [];
    sockets.forEach(ws => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
      }
    });
  }

  broadcastToRole(role: string, data: any) {
    this.wss?.clients.forEach((client: any) => {
      const typedClient = client as AuthenticatedSocket;
      if (typedClient.readyState === WebSocket.OPEN && typedClient.user?.role === role) {
        typedClient.send(JSON.stringify(data));
      }
    });
  }
}

export const wsManager = new WebSocketManager();
