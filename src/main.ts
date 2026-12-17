import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { ConfigService } from './config/config.service';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { timingSafeEqual } from 'crypto';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';

async function bootstrap(): Promise<void> {
  const logger = new Logger('TeleMindBootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const configService = app.get(ConfigService);
  const port = configService.port;

  app.set('trust proxy', 1);
  app.use(helmet());

  // Lightweight IP rate limiter for auth and AI endpoints (works behind Nginx trust proxy)
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const applyRateLimit = (prefix: string, maxRequests: number, windowMs: number) => {
    return (req: Request, res: Response, next: NextFunction) => {
      if (!req.path.startsWith(prefix)) {
        next();
        return;
      }
      const now = Date.now();
      const key = `${prefix}:${req.ip || 'unknown'}`;
      const bucket = rateBuckets.get(key);
      if (!bucket || now > bucket.resetAt) {
        if (rateBuckets.size > 5000) rateBuckets.clear();
        rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }
      if (bucket.count >= maxRequests) {
        res.status(429).json({ statusCode: 429, message: 'Too many requests. Please try again shortly.' });
        return;
      }
      bucket.count += 1;
      next();
    };
  };
  app.use(applyRateLimit('/api/v1/auth', 15, 60_000));
  app.use(applyRateLimit('/api/v1/knowledge/ask', 30, 60_000));

  if (configService.nodeEnv === 'production') {
    app.use('/admin/queues', (req: Request, res: Response, next: NextFunction) => {
      if (!configService.queueDashboardUsername || !configService.queueDashboardPassword) {
        res.status(403).send('Queue dashboard is disabled in production.');
        return;
      }
      const authorization = req.headers.authorization;
      const encoded = authorization?.startsWith('Basic ') ? authorization.slice(6) : '';
      let suppliedUsername = '';
      let suppliedPassword = '';
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separator = decoded.indexOf(':');
      if (separator >= 0) {
        suppliedUsername = decoded.slice(0, separator);
        suppliedPassword = decoded.slice(separator + 1);
      }

      const matches = (supplied: string, expected: string): boolean => {
        const suppliedBuffer = Buffer.from(supplied);
        const expectedBuffer = Buffer.from(expected);
        return suppliedBuffer.length === expectedBuffer.length && timingSafeEqual(suppliedBuffer, expectedBuffer);
      };

      if (
        matches(suppliedUsername, configService.queueDashboardUsername) &&
        matches(suppliedPassword, configService.queueDashboardPassword)
      ) {
        next();
        return;
      }
      res.setHeader('WWW-Authenticate', 'Basic realm="TeleMind queue dashboard"');
      res.status(401).send('Authentication required');
    });
  }

  app.setGlobalPrefix('api/v1', {
    exclude: ['admin/queues', 'admin/queues/(.*)', 'health'],
  });
  if (configService.corsOrigins.length > 0) {
    app.enableCors({ origin: configService.corsOrigins });
  }
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  await app.listen(port, '0.0.0.0');
  logger.log(`TeleMind is listening on port ${port} at /api/v1`);
  logger.log(`Bull-Board Queue Dashboard: port ${port}/admin/queues`);
}

void bootstrap();
