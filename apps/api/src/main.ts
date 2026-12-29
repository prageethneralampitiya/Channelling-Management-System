import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import * as classValidator from 'class-validator';
import * as classTransformer from 'class-transformer';
import { AppModule } from './app.module';
import { securityHeadersMiddleware } from './common/middleware/security-headers.middleware';
import { requestContextMiddleware } from './common/utils/request-context';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(requestContextMiddleware);
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      validatorPackage: classValidator,
      transformerPackage: classTransformer,
    }),
  );

  const port = process.env.API_PORT || 4000;
  await app.listen(port);
  console.log(`Clinic CMS API running on http://localhost:${port}/api`);
}

bootstrap();

