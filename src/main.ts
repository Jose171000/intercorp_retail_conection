import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // ─── Swagger ────────────────────────────────────────────────────────────────
  const config = new DocumentBuilder()
    .setTitle('Intercorp Retail Conection')
    .setDescription(
      'API de control para el web scraper de Intercorp Retail Seller Center. ' +
      'Permite disparar manualmente el ciclo de revisión de órdenes y consultar ' +
      'el registro de ventas ya sincronizadas con el integrador Yuju.',
    )
    .setVersion('1.0')
    .addTag('debug', 'Endpoints de prueba y monitoreo del sistema')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
    customSiteTitle: 'Intercorp Retail Conection – API Docs',
  });
  // ────────────────────────────────────────────────────────────────────────────

  await app.listen(process.env.PORT ?? 3000);
  console.log(`\n🚀 Servidor corriendo en: http://localhost:${process.env.PORT ?? 3000}`);
  console.log(`📖 Swagger docs en:       http://localhost:${process.env.PORT ?? 3000}/api\n`);
}
bootstrap();
