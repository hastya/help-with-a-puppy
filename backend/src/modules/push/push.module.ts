import { BullModule, Processor, WorkerHost } from '@nestjs/bullmq';
import { Global, Logger, Module } from '@nestjs/common';
import { Job } from 'bullmq';
import { env } from '../../config/env';
import { FcmPushTransport, RuStorePushTransport } from './push.providers';
import { PUSH_QUEUE, PushService } from './push.service';

/**
 * Воркер очереди push. В dev запускается в процессе API (WORKER_IN_PROCESS=true),
 * в prod — отдельным контейнером `worker` (node dist/src/worker.js) — ТЗ §3.3.
 * Неудачные задания после 3 попыток остаются в failed (DLQ) — видны в админке «Фоновые задачи».
 */
@Processor(PUSH_QUEUE)
export class PushWorker extends WorkerHost {
  private log = new Logger('PushWorker');
  constructor(private push: PushService) {
    super();
  }
  async process(job: Job<{ notificationId: string }>) {
    if (job.name === 'deliver') await this.push.deliver(job.data.notificationId);
  }
}

const queue = BullModule.registerQueue({ name: PUSH_QUEUE });
const workerProviders = env.workerInProcess || process.env.HWP_PROCESS === 'worker' ? [PushWorker] : [];

@Global()
@Module({
  imports: [queue],
  providers: [PushService, RuStorePushTransport, FcmPushTransport, ...workerProviders],
  exports: [PushService, queue],
})
export class PushModule {}
