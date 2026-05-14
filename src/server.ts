import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import http from 'http';
import { Server } from 'socket.io';
import cron from 'node-cron';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

// Rutas Reales
import { authRouter } from './routes/auth';
import { salesRouter } from './routes/sales';
import { inventoryRouter } from './routes/inventory';
import { categoriesRouter } from './routes/categories';
import { shippingRouter } from './routes/shipping';
import { adminRouter } from './routes/admin';
import { notificationsRouter } from './routes/notifications';
import { webmasterRouter } from './routes/webmaster';
import { profileRouter } from './routes/profile';
import { wishlistRouter } from './routes/wishlist';
import { uploadsRouter } from './routes/uploads';
import { emailTemplatesRouter } from './routes/emailTemplates';
import { bulkUploadRouter } from './routes/bulk-upload';
import { rolesRouter } from './routes/roles';
import { couponsRouter } from './routes/coupons';
import { reviewsRouter } from './routes/reviews';
import cartRouter from './routes/cart';

// Servicios
import { cancelPendingOrders } from './services/cronService';
import { runCrmRetentionEngine } from './services/crmService';
import { setIo } from './lib/websocket';
import prisma from './lib/prisma';

dotenv.config();

const app = express();
const server = http.createServer(app);
export const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

// Registrar io en el módulo websocket para romper la dependencia circular con notificationService
setIo(io);

// Middleware de Seguridad (Configurado para permitir media y assets locales)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "blob:", "http://127.0.0.1:3001", "https://ui.shadcn.com"],
      mediaSrc: ["'self'", "data:", "blob:", "http://127.0.0.1:3001"],
      connectSrc: ["'self'", "ws:", "http://127.0.0.1:3001"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
    },
  },
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// Rate Limiting Global: Ajustado para permitir navegación fluida en SPAs chatties
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: process.env.NODE_ENV === 'production' ? 1000 : 10000, 
  message: { detail: 'Demasiadas peticiones desde esta IP, intente de nuevo en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(globalLimiter);

// CORS: Lee origenes permitidos desde la variable de entorno CORS_ALLOWED_ORIGINS
const corsOrigins = process.env.CORS_ALLOWED_ORIGINS
  ? process.env.CORS_ALLOWED_ORIGINS.split(',')
  : ['http://localhost:3000', 'http://127.0.0.1:3000'];

app.use(cors({
  origin: (origin, callback) => {
    // Permitir peticiones sin origin (Postman, mobile apps, webhooks de Mercado Pago)
    if (!origin) return callback(null, true);
    if (corsOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: Origen ${origin} no permitido`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-session-id'],
}));

// Confiamos en el primer proxy reverso (nginx / IIS ARR) para obtener IP real del cliente
app.set('trust proxy', 1);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─── CARPETAS ESTÁTICAS (IMÁGENES) ───────────────────────────
app.use('/content', express.static(path.join(__dirname, '../content')));

import sharp from 'sharp';

// 2. Validación de archivos locales: Fallback global para evitar 404s en el Frontend
// Si express.static no encuentra el archivo en /content, este middleware responde con
// un PNG generado a partir del SVG. Next.js acepta PNGs para optimización, evitando errores 400 y 404.
const placeholderSvg = Buffer.from(
  `<svg viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="200" fill="#F8FAFC" /><rect x="0" y="0" width="200" height="200" stroke="#E2E8F0" stroke-width="2" fill="none" /><rect x="40" y="50" width="120" height="100" rx="10" stroke="#CBD5E1" stroke-width="4" fill="#F1F5F9" /><rect x="90" y="68" width="20" height="64" rx="5" fill="#94A3B8" /><rect x="68" y="90" width="64" height="20" rx="5" fill="#94A3B8" /><text x="100" y="175" font-family="system-ui, sans-serif" font-size="11" fill="#94A3B8" text-anchor="middle">Sin imagen</text></svg>`,
  'utf-8'
);

let fallbackPngBuffer: Buffer | null = null;
sharp(placeholderSvg).png().toBuffer().then(buf => {
  fallbackPngBuffer = buf;
}).catch(err => console.error("Error generando PNG fallback:", err));

app.use('/content', (req, res, next) => {
  if (fallbackPngBuffer) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).send(fallbackPngBuffer);
  } else {
    res.status(404).send('Not found');
  }
});

// Inyectar Socket.io
app.use((req: any, res, next) => {
  req.io = io;
  next();
});

// ─── REGISTRO DE RUTAS (CONCORDANCIA TOTAL CON EL FRONTEND) ───

// 1. Autenticación (Prioridad Crítica)
app.use('/api/v1/auth', authRouter);

// 2. Configuración Global y Roles
app.use('/api/v1/roles', rolesRouter); 
app.use('/api/v1', webmasterRouter); 
app.use('/api/v1/sales', salesRouter);
app.use('/api/v1/inventory', inventoryRouter); 
app.use('/api/v1/categories', categoriesRouter);
app.use('/api/v1/shipping', shippingRouter);

// Rutas de Administración y Dashboard con Alias
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/dashboard', adminRouter);

app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/profile', profileRouter);
app.use('/api/v1/wishlist', wishlistRouter);
app.use('/api/v1/uploads', uploadsRouter);
app.use('/api/v1/email-templates', emailTemplatesRouter);
app.use('/api/v1/bulk-upload', bulkUploadRouter);
app.use('/api/v1/coupons', couponsRouter);
app.use('/api/v1/reviews', reviewsRouter);
app.use('/api/v1/cart', cartRouter);

// Socket.io Connection
io.on('connection', (socket) => {
  socket.on('disconnect', () => {
    // console.log('Cliente desconectado:', socket.id);
  });
});

// Root check
app.get('/', (req, res) => {
  res.json({ message: 'Biosani API v2.1 Online', status: 'ready' });
});

// ─── ROBOT CRON ────────────
cron.schedule('0 * * * *', async () => {
  await cancelPendingOrders();
});

// ─── CRM RETENTION ENGINE ────────────
// Desactivado temporalmente para pruebas de rendimiento
// cron.schedule('0 * * * *', async () => {
//   await runCrmRetentionEngine();
// });

const port = parseInt(process.env.PORT || '3001', 10);

server.listen(port, '0.0.0.0', () => {
   console.log(`🚀 Servidor activo en puerto ${port}`);
});

// ─── MANEJO GLOBAL DE ERRORES (SANITIZACIÓN) ────────────
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('[SERVER ERROR]:', err);
  
  // No exponemos detalles técnicos en producción
  const message = process.env.NODE_ENV === 'production' 
    ? 'Ocurrió un error interno en el servidor' 
    : err.message;

  res.status(err.status || 500).json({
    detail: message
  });
});

// ─── BLINDAJE CONTRA CAÍDAS (PANIC PROTECTION) ────────────
process.on('uncaughtException', (err) => {
  console.error('💥 UNCAUGHT EXCEPTION! Apagando servidor de forma segura...', err);
  // En producción, aquí se podría integrar con un logger externo (Sentry/NewRelic)
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 UNHANDLED REJECTION! Promesa no manejada:', promise, 'razón:', reason);
});

// Cierre de seguridad (Graceful Shutdown)
process.on('SIGTERM', () => {
  console.log('🛑 SIGTERM RECIBIDO. Cerrando conexiones...');
  server.close(() => {
    prisma.$disconnect();
    console.log('✨ Servidor y base de datos cerrados.');
    process.exit(0);
  });
});

export default app;
