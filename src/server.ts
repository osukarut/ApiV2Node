import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import http from 'http';
import { Server } from 'socket.io';
import cron from 'node-cron';

// Rutas
import { authRouter } from './routes/auth';
import { salesRouter } from './routes/sales';
import { productsRouter } from './routes/products';
import { categoriesRouter } from './routes/categories';
import { shippingRouter } from './routes/shipping';
import { adminRouter } from './routes/admin';
import { notificationRouter } from './routes/notifications';
import { dashboardRouter } from './routes/dashboard';
import { clientRouter } from './routes/client';

// Servicios
import { cancelPendingOrders } from './services/cronService';

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Archivos Estáticos
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Inyectar Socket.io en las peticiones (opcional para controladores internos)
app.use((req: any, res, next) => {
  req.io = io;
  next();
});

// Registrar Rutas
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/sales', salesRouter);
app.use('/api/v1/products', productsRouter);
app.use('/api/v1/categories', categoriesRouter);
app.use('/api/v1/shipping', shippingRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/notifications', notificationRouter);
app.use('/api/v1/dashboard', dashboardRouter);
app.use('/api/v1/client', clientRouter);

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

// ─── ROBOT CRON: Cancelación automática cada hora ────────────
cron.schedule('0 * * * *', async () => {
  // console.log('[CRON] Verificando pedidos pendientes vencidos...');
  await cancelPendingOrders();
});

const PORT = process.env.PORT || 3000;

// IMPORTANTE: En Windows, escuchar en '0.0.0.0' asegura que tanto localhost (::1) como 127.0.0.1 conecten.
server.listen(Number(PORT), '0.0.0.0', () => {
  // console.log(`🚀 Biosani API v2.1 [Granular Perms] corriendo en puerto ${PORT}`);
});

export default app;
