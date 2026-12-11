import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/**
 * Отдельный процесс-воркер (prod): обрабатывает очередь push и выполняет cron-задачи.
 * Запуск: HWP_PROCESS=worker CRON_ENABLED=true node dist/src/worker.js
 * API-реплики при этом запускаются с WORKER_IN_PROCESS=false и CRON_ENABLED=false.
 */
process.env.HWP_PROCESS = 'worker';
async function bootstrap() {
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
  Logger.log('Worker started (push queue + cron)', 'Worker');
}
bootstrap();
