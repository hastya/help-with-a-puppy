import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { PetsService } from '../pets/pets.service';

/**
 * Фоновые регламентные задачи (cron). Время — UTC.
 *  - 19:15 UTC (00:15 Екатеринбург): пересчёт возрастных стадий (ТЗ §2.4.2).
 *  - 20:00 UTC: окончательное удаление питомцев и аккаунтов после 30-дневного grace-периода (ТЗ §2.4.5, §5.7).
 *  - каждые 6 ч: продление расписания приёмов лекарств на 14 дней вперёд.
 */
@Injectable()
export class JobsService {
  private log = new Logger('Jobs');
  constructor(private prisma: PrismaService, private pets: PetsService, private audit: AuditService) {}

  @Cron('15 19 * * *')
  async recalcStages() {
    if (!env.cronEnabled) return;
    const n = await this.pets.recalcAllStages();
    this.log.log(`stages recalculated, changed=${n}`);
  }

  @Cron('0 */6 * * *')
  async extendMedSchedules() {
    if (!env.cronEnabled) return;
    const courses = await this.prisma.medCourse.findMany({ where: { status: 'active', isPrn: false } });
    for (const c of courses) await this.pets.scheduleAdministrations(c.id);
    // Автозавершение курсов, у которых прошла дата окончания
    await this.prisma.medCourse.updateMany({ where: { status: 'active', endDate: { lt: new Date(Date.now() - 86_400_000) } }, data: { status: 'completed' } });
    // Пропущенные приёмы старше 12 часов → missed (для расчёта adherence)
    await this.prisma.medAdministration.updateMany({ where: { status: 'pending', scheduledAt: { lt: new Date(Date.now() - 12 * 3600_000) } }, data: { status: 'missed' } });
  }

  @Cron('0 20 * * *')
  async purge() {
    if (!env.cronEnabled) return;
    const border = new Date(Date.now() - 30 * 86_400_000);
    const pets = await this.prisma.pet.deleteMany({ where: { deletedAt: { lt: border } } });
    const users = await this.prisma.user.findMany({ where: { status: 'pending_deletion', deletionScheduledAt: { lt: new Date() } }, select: { id: true } });
    for (const u of users) {
      // TODO: удаление файлов пользователя из хранилища и подтверждение на email (account_deletion)
      await this.prisma.user.delete({ where: { id: u.id } });
      await this.audit.system('user.hard_deleted', 'user', u.id);
    }
    this.log.log(`purge: pets=${pets.count}, users=${users.length}`);
  }
}
