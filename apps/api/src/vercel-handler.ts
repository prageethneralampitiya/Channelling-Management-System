import 'reflect-metadata';
import type { Express } from 'express';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express: () => Express = require('express');
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ExpressAdapter } from '@nestjs/platform-express';
import * as classValidator from 'class-validator';
import * as classTransformer from 'class-transformer';
import { AppModule } from './app.module';
import { securityHeadersMiddleware } from './common/middleware/security-headers.middleware';
import { requestContextMiddleware } from './common/utils/request-context';

let cachedExpressApp: Express | null = null;
let initPromise: Promise<Express> | null = null;

async function getExpressApp(): Promise<Express> {
  if (cachedExpressApp) return cachedExpressApp;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const expressApp = express();
    expressApp.disable('x-powered-by');
    expressApp.use((express as any).json({ limit: '5mb' }));
    expressApp.use((express as any).urlencoded({ extended: true, limit: '5mb' }));

    const app = await NestFactory.create(AppModule, new ExpressAdapter(expressApp));
    app.use(securityHeadersMiddleware);
    app.use(requestContextMiddleware);
    app.setGlobalPrefix('api');

    const rawOrigins = process.env.CORS_ORIGIN || 'https://sethsa.vercel.app,http://localhost:3000';
    const allowedOrigins = rawOrigins
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean);

    app.enableCors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
    });

    expressApp.get('/api/health', (_req, res) => {
      res.json({ status: 'ok', runtime: 'vercel', timestamp: new Date().toISOString() });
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

    await app.init();
    cachedExpressApp = expressApp;
    return expressApp;
  })();

  return initPromise;
}

export default async function handler(req: any, res: any) {
  const expressApp = await getExpressApp();
  return expressApp(req, res);
}
