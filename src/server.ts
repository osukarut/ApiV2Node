import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import cron from 'node-cron';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { authRouter } from './routes/auth';
import { inventoryRouter } from './routes/inventory';
import { categoriesRouter } from './routes/categories';
import { salesRouter } from './routes/sales';
import { shippingRouter } from './routes/shipping';
import { adminRouter } from './routes/admin';
import { profileRouter } from './routes/profile';
import { uploadsRouter } from './routes/uploads';
import { notificationsRouter } from './routes/notifications';
import { emailTemplatesRouter } from './routes/emailTemplates';
import { wishlistRouter } from './routes/wishlist';
import { webmasterRouter } from './routes/webmaster';
import { cancelPendingOrders } from './services/cronService';
import { wsManager }           from './lib/websocket';
import { errorHandler }        from './middleware/errorHandler';
import http                    from 'http';

const app = express();
const PORT = process.env.PORT || 3001;

// ─── SEGURIDAD Y LOGS (MODO DEPURACIÓN) ───────────────────────
/*
app.use(helmet({
  crossOriginResourcePolicy: false,
  hsts: false,
  contentSecurityPolicy: false, 
}));
*/
app.use(morgan('dev'));

// Desactivado temporalmente para pruebas de QA automáticas
/*
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, 
  max: 100, 
  message: { detail: 'Demasiadas peticiones desde esta IP' }
});
app.use('/api/', limiter);
*/

// ─── CORS ───────────────────────────────────────────────────
const localDefault = [
  'http://localhost:3000', 
  'http://127.0.0.1:3000', 
  'http://localhost:3001', 
  'http://127.0.0.1:3001'
];
const envOrigins = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
const allowedOrigins = [...new Set([...localDefault, ...envOrigins])];

app.use(cors({
  origin: true, // Permitir cualquier origen en modo QA/Desarrollo local
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

// ─── BODY PARSING ────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ─── ARCHIVOS ESTÁTICOS ──────────────────────────────────────
app.use('/content', express.static(path.join(__dirname, '..', 'content')));

// ─── RUTAS API v1 ────────────────────────────────────────────
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/inventory', inventoryRouter);
app.use('/api/v1/categories', categoriesRouter);
app.use('/api/v1/sales', salesRouter);
app.use('/api/v1/shipping', shippingRouter);
app.post('/api/v1/shipping/quote-direct', (req, res) => {
  res.json({ message: "Direct quote path works" });
});
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/dashboard', adminRouter); // Compatibilidad con Front
app.use('/api/v1/profile', profileRouter);
app.use('/api/v1/uploads', uploadsRouter);
app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/email-templates', emailTemplatesRouter);
app.use('/api/v1/wishlist', wishlistRouter);
// Rutas del webmaster (home features, widgets, themes, social, site config, payment, email)
app.use('/api/v1', webmasterRouter);

// ─── HEALTH CHECK ────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Biosani API v2.0 (Node.js)', timestamp: new Date().toISOString() });
});

// ─── ROBOT CRON: Cancelación automática cada hora ────────────
cron.schedule('0 * * * *', async () => {
  console.log('[CRON] Verificando pedidos pendientes vencidos...');
  await cancelPendingOrders();
});

// ─── ERROR HANDLING (DEBE IR AL FINAL) ───────────────────────
app.use(errorHandler);

// ─── INICIAR SERVIDOR ────────────────────────────────────────
const server = http.createServer(app);
wsManager.init(server);

// IMPORTANTE: En Windows, escuchar en '0.0.0.0' asegura que tanto localhost (::1) como 127.0.0.1 conecten.
server.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`🚀 Biosani API v2.1 [Granular Perms] corriendo en puerto ${PORT}`);
});

export default app;
