import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ProblemFilter } from './common/problem.filter';
import { assertProductionSecrets, env } from './config/env';

/**
 * Точка входа API.
 *  - Все маршруты под префиксом /api/v1 (ТЗ §8.1).
 *  - Swagger/OpenAPI: http://localhost:3001/api/docs (в production отключается).
 *  - Слушает 0.0.0.0 — чтобы телефон в той же Wi-Fi сети мог обращаться к API локального ПК.
 */
async function bootstrap() {
  assertProductionSecrets();
  // BigInt (storageUsedBytes) → JSON
  (BigInt.prototype as any).toJSON = function () { return Number(this); };
  const app = await NestFactory.create(AppModule, { logger: ['log', 'warn', 'error'] });
  app.setGlobalPrefix('api/v1');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({ origin: env.corsOrigins, credentials: true });
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  app.useGlobalFilters(new ProblemFilter());
  // За reverse-proxy (Nginx) — корректный IP клиента из X-Forwarded-For
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);
  if (env.appEnv !== 'production') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Help with a pet API').setVersion('1.0').addBearerAuth().build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  await app.listen(env.port, '0.0.0.0');
  Logger.log(`API: http://0.0.0.0:${env.port}/api/v1  (docs: /api/docs)`, 'Bootstrap');
}
bootstrap();
