const { PrismaClient } = require('@prisma/client');
const { MercadoPagoConfig, Preference } = require('mercadopago');
const prisma = new PrismaClient();

async function testMP() {
  console.log('[MP_TEST] Iniciando prueba de conexión con Mercado Pago...');
  
  try {
    const config = await prisma.payment_config.findFirst({
      where: { provider: 'mercadopago', is_active: true }
    });

    if (!config || !config.access_token) {
      console.error('[MP_TEST] Error: No se encontró configuración activa de Mercado Pago en la DB.');
      return;
    }

    console.log(`[MP_TEST] Token encontrado: ${config.access_token.substring(0, 10)}... (Sandbox: ${config.access_token.startsWith('TEST-')})`);

    const client = new MercadoPagoConfig({ accessToken: config.access_token });
    const preference = new Preference(client);

    const body = {
      items: [
        {
          id: 'test-001',
          title: 'Producto de Prueba Biosäni',
          quantity: 1,
          unit_price: 10.50,
          currency_id: 'MXN'
        }
      ],
      back_urls: {
        success: 'http://localhost:3000/success',
        failure: 'http://localhost:3000/failure'
      },
      auto_return: 'approved'
    };

    console.log('[MP_TEST] Intentando crear preferencia...');
    const result = await preference.create({ body });
    
    console.log('[MP_TEST] ¡ÉXITO!');
    console.log(`[MP_TEST] Preference ID: ${result.id}`);
    console.log(`[MP_TEST] Sandbox Init Point: ${result.sandbox_init_point}`);
    console.log(`[MP_TEST] Production Init Point: ${result.init_point}`);

  } catch (error) {
    console.error('[MP_TEST] Error crítico al conectar con Mercado Pago:');
    if (error.cause) {
      console.error(JSON.stringify(error.cause, null, 2));
    } else {
      console.error(error);
    }
  } finally {
    await prisma.$disconnect();
  }
}

testMP();
