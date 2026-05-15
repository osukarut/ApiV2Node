const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function setupZeptoMail() {
  console.log('--- CONFIGURANDO ZEPTOMAIL (SCHEMA EXACTO) ---');

  const config = {
    provider_name: 'ZeptoMail',
    name: 'ZeptoMail Professional',
    smtp_server: 'smtp.zeptomail.com',
    smtp_port: 587,
    smtp_username: 'emailapikey',
    smtp_password: 'wSsVR61//xb3WKp5lTKrI7hskFxVDwvzEkh4jlry4nP0TPzG8cc7k0ybAg/ySKRORW9uEGNB9rt7yhsChDsIhtotwlEDACiF9mqRe1U4J3x17qnvhDzKX2VVlhaNLo4LxAtpnWJoFcEr+g==',
    sender_email: 'no-reply@tiendaenlineabiosani.com',
    sender_name: 'BioSäni Equipamiento',
    from_email: 'no-reply@tiendaenlineabiosani.com',
    from_name: 'BioSäni',
    is_active: true,
    is_sandbox: false
  };

  try {
    // 1. Desactivar todos los demás
    await prisma.email_credentials.updateMany({
      data: { is_active: false }
    });

    // 2. Buscar si ya existe ZeptoMail por servidor
    const existing = await prisma.email_credentials.findFirst({
        where: { smtp_server: 'smtp.zeptomail.com' }
    });

    if (existing) {
        await prisma.email_credentials.update({
            where: { id: existing.id },
            data: config
        });
        console.log('✅ ZeptoMail actualizado con éxito.');
    } else {
        await prisma.email_credentials.create({
            data: config
        });
        console.log('✅ ZeptoMail creado con éxito.');
    }

  } catch (error) {
    console.error('❌ Error fatal:', error);
  } finally {
    await prisma.$disconnect();
  }
}

setupZeptoMail();
