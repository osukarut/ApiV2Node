import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import http from 'http';
import { Server } from 'socket.io';
import cron from 'node-cron';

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

// Servicios
import { cancelPendingOrders } from './services/cronService';

dotenv.config();

const app = express();
const server = http.createServer(app);
export const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─── CARPETAS ESTÁTICAS (IMÁGENES) ───────────────────────────
app.use('/content', express.static(path.join(__dirname, '../content')));
app.use('/uploads', express.static(path.join(__dirname, '../content/misc')));

// Inyectar Socket.io
app.use((req: any, res, next) => {
  req.io = io;
  next();
});

// ─── REGISTRO DE RUTAS (CONCORDANCIA TOTAL CON EL FRONTEND) ───

// 1. Rutas de Configuración Global y Roles (Prioridad Alta)
app.use('/api/v1/roles', rolesRouter); 
app.use('/api/v1', webmasterRouter); 

// 2. Rutas de Negocio
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/sales', salesRouter);
app.use('/api/v1/products', inventoryRouter); 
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

// Socket.io Connection
io.on('connection', (socket) => {
  // console.log('Nuevo cliente Socket.io conectado:', socket.id);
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
  // console.log('[CRON] Verificando pedidos pendientes vencidos...');
  await cancelPendingOrders();
});

const PORT = process.env.PORT || 3001;

server.listen(Number(PORT), '0.0.0.0', () => {
  // console.log(`🚀 Biosani API v2.1 corriendo en puerto ${PORT}`);
});

export default app;
