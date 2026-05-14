import { Router } from 'express';
import prisma from '../lib/prisma';
import jwt from 'jsonwebtoken';

const router = Router();

const verifyOptionalToken = async (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        try {
            const payload = jwt.verify(token, process.env.JWT_SECRET!) as any;
            const user = await prisma.users.findUnique({ 
                where: { email: payload.sub },
                include: { role_rel: true }
            });
            if (user && user.is_active) {
                req.user = { id: user.id, email: user.email, role: user.role_rel.name };
            }
        } catch (err) {}
    }
    next();
};

// Obtener carrito o crearlo
router.get('/', verifyOptionalToken, async (req: any, res: any) => {
    try {
        const userId = req.user?.id;
        const sessionId = req.headers['x-session-id'] || req.query.sessionId;

        let cart;
        
        if (userId) {
            cart = await prisma.carts.findFirst({
                where: { user_id: userId },
                include: { cart_items: { include: { products: { select: { name: true, price: true, offer_price: true, is_offer: true, image_url: true, has_iva: true } } } } }
            });
        } else if (sessionId) {
            cart = await prisma.carts.findUnique({
                where: { session_id: sessionId },
                include: { cart_items: { include: { products: { select: { name: true, price: true, offer_price: true, is_offer: true, image_url: true, has_iva: true } } } } }
            });
        }

        if (!cart) {
            return res.json({ id: null, items: [] });
        }

        // Formatear la respuesta para coincidir con Zustand de frontend
        const formattedItems = cart.cart_items.map(item => ({
            id: item.product_id,
            name: item.products.name,
            price: Number(item.products.price),
            offer_price: item.products.offer_price ? Number(item.products.offer_price) : null,
            is_offer: item.products.is_offer,
            has_iva: item.products.has_iva,
            image_url: item.products.image_url,
            quantity: item.quantity
        }));

        res.json({ id: cart.id, items: formattedItems });
    } catch (error) {
        res.status(500).json({ message: 'Error fetching cart', error });
    }
});

// Sincronizar carrito completo (desde LocalStorage hacia la Base de Datos)
router.post('/sync', verifyOptionalToken, async (req: any, res: any) => {
    try {
        const userId = req.user?.id;
        const { sessionId, items } = req.body;

        if (!userId && !sessionId) {
            return res.status(400).json({ message: "UserId or SessionId is required" });
        }

        // Buscar o crear carrito
        let cart;
        if (userId) {
            cart = await prisma.carts.findFirst({ where: { user_id: userId } });
            if (!cart) cart = await prisma.carts.create({ data: { user_id: userId } });
        } else {
            cart = await prisma.carts.findUnique({ where: { session_id: sessionId } });
            if (!cart) cart = await prisma.carts.create({ data: { session_id: sessionId } });
        }

        // Eliminar items actuales
        await prisma.cart_items.deleteMany({ where: { cart_id: cart.id } });

        // Insertar los nuevos items
        if (items && items.length > 0) {
            const dataToInsert = items.map((item: any) => ({
                cart_id: cart.id,
                product_id: Number(item.id),
                quantity: Number(item.quantity),
                price: Number(item.is_offer && item.offer_price ? item.offer_price : item.price)
            }));
            await prisma.cart_items.createMany({ data: dataToInsert });
        }

        // Actualizar el timestamp del carrito para el CRM
        await prisma.carts.update({
            where: { id: cart.id },
            data: { updated_at: new Date() }
        });

        res.json({ success: true, message: "Cart synced successfully", cartId: cart.id });
    } catch (error) {
        console.error("Sync Cart Error:", error);
        res.status(500).json({ message: 'Error syncing cart' });
    }
});

// Vaciar carrito tras la compra
router.delete('/clear', verifyOptionalToken, async (req: any, res: any) => {
    try {
        const userId = req.user?.id;
        const sessionId = req.headers['x-session-id'] || req.body.sessionId;

        if (userId) {
            const cart = await prisma.carts.findFirst({ where: { user_id: userId } });
            if (cart) await prisma.cart_items.deleteMany({ where: { cart_id: cart.id } });
        } else if (sessionId) {
            const cart = await prisma.carts.findUnique({ where: { session_id: sessionId } });
            if (cart) await prisma.cart_items.deleteMany({ where: { cart_id: cart.id } });
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ message: 'Error clearing cart' });
    }
});

export default router;
