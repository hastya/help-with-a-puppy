import { BullModule } from '@nestjs/bullmq';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './common/audit.service';
import { jwtModuleOptions } from './common/auth';
import { CryptoModule } from './common/crypto.service';
import { env } from './config/env';
import { AdminAuthController } from './modules/admin/admin-auth.controller';
import { AdminDictionariesController } from './modules/admin/admin-dictionaries.controller';
import { AdminFilesController } from './modules/admin/admin-files.controller'; // v0.2.0 ДОБАВЛЕНО
import { AdminLegalController } from './modules/admin/admin-legal.controller'; // v0.2.0 ДОБАВЛЕНО (4.2)
import { AdminMiscController } from './modules/admin/admin-misc.controller';
import { AdminSupportController } from './modules/admin/admin-support.controller'; // v0.2.0 ДОБАВЛЕНО (3.4c-2)
import { AdminUsersController } from './modules/admin/admin-users.controller';
import { AdminUsersV020Controller } from './modules/admin/admin-users-v020.controller'; // v0.2.0 ДОБАВЛЕНО
import { AdminVideoController } from './modules/admin/admin-video.controller'; // v0.2.0 ДОБАВЛЕНО (3.3d-2)
import { AdminWeightController } from './modules/admin/admin-weight.controller'; // v0.2.0 ДОБАВЛЕНО
import { AuthTrustController } from './modules/auth/auth-trust.controller'; // v0.2.0 ДОБАВЛЕНО (3.4d)
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { CatalogController } from './modules/catalog/catalog.controller';
import { JobsService } from './modules/jobs/jobs.service';
import { LegalController, MeLegalController } from './modules/legal/legal.controller'; // v0.2.0 ДОБАВЛЕНО (4.2)
import { LegalService } from './modules/legal/legal.service'; // v0.2.0 ДОБАВЛЕНО (4.2)
import { MailModule } from './modules/mail/mail.service';
import { MeContactsController } from './modules/me/me-contacts.controller'; // v0.2.0 ДОБАВЛЕНО (3.4a)
import { MeExpensesController } from './modules/me/me-expenses.controller'; // v0.2.0 ДОБАВЛЕНО (3.4c-1)
import { MeSupportController } from './modules/me/me-support.controller'; // v0.2.0 ДОБАВЛЕНО (3.4c-1)
import { MeController } from './modules/me/me.controller';
import { UserAvatarsController } from './modules/me/user-avatars.controller'; // v0.2.0 ДОБАВЛЕНО
import { NutritionController } from './modules/pets/nutrition.controller'; // v0.2.0 ДОБАВЛЕНО (2.10)
import { NutritionService } from './modules/pets/nutrition.service'; // v0.2.0 ДОБАВЛЕНО (2.10)
import { PetMediaController } from './modules/pets/pet-media.controller'; // v0.2.0 ДОБАВЛЕНО (3.4b-2)
import { PetsController } from './modules/pets/pets.controller';
import { PetsService } from './modules/pets/pets.service';
import { ReportsService } from './modules/pets/reports.service';
import { TrainingController } from './modules/pets/training.controller'; // v0.2.0 ДОБАВЛЕНО (2.9)
import { TrainingService } from './modules/pets/training.service'; // v0.2.0 ДОБАВЛЕНО (2.9)
import { WeightParamsService } from './modules/pets/weight-params.service'; // v0.2.0 ДОБАВЛЕНО
import { PushModule } from './modules/push/push.module';
import { FilesController } from './modules/storage/files.controller'; // v0.2.0 ДОБАВЛЕНО
import { ImageService } from './modules/storage/image.service'; // v0.2.0 ДОБАВЛЕНО
import { SignedUrlService } from './modules/storage/signed-url.service'; // v0.2.0 ДОБАВЛЕНО
import { StorageModule } from './modules/storage/storage.service';
import { StorageSweeperService } from './modules/storage/storage-sweeper.service'; // v0.2.0 ДОБАВЛЕНО
import { PrismaModule, PrismaService } from './prisma/prisma.service';

/** Проверка живости для балансировщика / docker healthcheck / мониторинга: GET /api/v1/health */
@Controller('health')
class HealthController {
  constructor(private prisma: PrismaService) {}
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', env: env.appEnv, time: new Date().toISOString(), version: process.env.APP_VERSION ?? 'dev' };
  }
}

const redis = new URL(env.redisUrl);

/**
 * Корневой модуль API. Структура по доменам (ТЗ §1: core, data, domain, feature:*):
 *  common/   — авторизация, шифрование, аудит, ошибки
 *  domain/   — чистые расчёты (без инфраструктуры)
 *  modules/  — фичи: auth, me, pets, catalog, push, admin, jobs
 *
 * v0.2.0 ИЗМЕНЕНО: в controllers добавлены AdminUsersV020Controller (этап 2.2), AdminWeightController (этап 2.4: расчёт веса для админа),
 * AdminFilesController и FilesController (этап 2.5: загрузка и отдача файлов), UserAvatarsController (этап 2.8: аватары от пользователя),
 * TrainingController (этап 2.9: отмена занятий, файлы занятий, свои навыки), NutritionController (этап 2.10: план питания, отмена кормлений);
 * в providers добавлены WeightParamsService (параметры расчёта веса из БД; нужен PetsService), ImageService, SignedUrlService, StorageSweeperService (этап 2.5), TrainingService (этап 2.9), NutritionService (этап 2.10).
 * [3.3d-2] ДОБАВЛЕНО: AdminVideoController (подключение аккаунтов Rutube/VK, список и импорт видео).
 * [3.4a] ДОБАВЛЕНО: MeContactsController (основной телефон и контакты пользователя).
 * [3.4b-2] ДОБАВЛЕНО: PetMediaController (галерея питомца для пользователя).
 * [3.4c-1] ДОБАВЛЕНО: MeExpensesController (правка расхода), MeSupportController (обращения: правка, архив, история).
 * [3.4c-2] ДОБАВЛЕНО: AdminSupportController (админские обращения: ответ, правка ответа, статус, история).
 * [3.4d] ДОБАВЛЕНО: AuthTrustController («доверенное устройство»: вход без кода, список и отзыв).
 * [4.2] ДОБАВЛЕНО: LegalController, MeLegalController (публичные документы и повторное подтверждение), AdminLegalController (админка: PDF соглашений с версиями), LegalService.
 * Остальное без изменений.
 */
@Module({
  imports: [
    PrismaModule, CryptoModule, AuditModule, MailModule, StorageModule,
    JwtModule.register({ global: true, ...jwtModuleOptions() }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    ScheduleModule.forRoot(),
    BullModule.forRoot({
      connection: { host: redis.hostname, port: Number(redis.port || 6379), password: redis.password || undefined, username: redis.username || undefined, tls: redis.protocol === 'rediss:' ? {} : undefined, maxRetriesPerRequest: null },
    }),
    PushModule,
  ],
  controllers: [HealthController, AuthController, AuthTrustController, MeController, MeContactsController, MeExpensesController, MeSupportController, UserAvatarsController, PetsController, PetMediaController, TrainingController, NutritionController, CatalogController, AdminAuthController, AdminUsersController, AdminUsersV020Controller, AdminWeightController, AdminFilesController, AdminVideoController, FilesController, AdminDictionariesController, AdminMiscController, AdminSupportController, LegalController, MeLegalController, AdminLegalController],
  providers: [AuthService, LegalService, WeightParamsService, PetsService, ReportsService, TrainingService, NutritionService, JobsService, ImageService, SignedUrlService, StorageSweeperService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
