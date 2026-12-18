import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { FcmPushTransport, PushTransport, RuStorePushTransport } from './push.providers';

export const PUSH_QUEUE = 'push';

/** Сегмент рассылки (W-32): все условия объединяются через AND */
export interface Segment {
  regionCode?: string;
  lifeStage?: string;
  sizeClass?: string;
  breedIds?: string[];
  appFlavor?: string;
  hasPets?: boolean;
  userIds?: string[];
  /** Маркетинговая рассылка — только пользователям с согласием на новости и акции (ТЗ §5.4) */
  marketing?: boolean;
}

/**
 * Рассылки и доставка push.
 *  1) Админ создаёт кампанию → preview охвата (audience) → отправка сейчас или по расписанию.
 *  2) Для каждого получателя создаётся запись UserNotification (центр уведомлений).
 *  3) В очередь BullMQ ставится job на отправку через доступные провайдеры (воркер — push.worker.ts).
 *  4) Приложение подтверждает получение (ACK) — растёт deliveredCount кампании.
 */
@Injectable()
export class PushService {
  private log = new Logger('Push');
  readonly transports: PushTransport[];

  constructor(private prisma: PrismaService, @InjectQueue(PUSH_QUEUE) private queue: Queue, rustore: RuStorePushTransport, fcm: FcmPushTransport) {
    this.transports = [rustore, fcm];
  }

  segmentWhere(s: Segment): Prisma.UserWhereInput {
    const petCond: Prisma.PetWhereInput = { deletedAt: null, archivedAt: null };
    if (s.lifeStage) petCond.lifeStage = s.lifeStage;
    if (s.sizeClass) petCond.sizeClass = s.sizeClass;
    if (s.breedIds?.length) petCond.breedId = { in: s.breedIds };
    const needPets = s.hasPets || s.lifeStage || s.sizeClass || s.breedIds?.length;
    return {
      status: 'active',
      deletedAt: null,
      settings: { pushEnabled: true, ...(s.marketing ? { marketingPushOptIn: true } : {}) },
      ...(s.regionCode ? { regionCode: s.regionCode } : {}),
      ...(s.userIds?.length ? { id: { in: s.userIds } } : {}),
      ...(s.appFlavor ? { devices: { some: { appFlavor: s.appFlavor } } } : {}),
      ...(needPets ? { pets: { some: petCond } } : {}),
    };
  }

  /** Live-охват сегмента (показывается в форме кампании до отправки) */
  async audience(s: Segment) {
    const where = this.segmentWhere(s);
    const [total, withToken] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.count({ where: { ...where, devices: { some: { pushTokens: { some: { isValid: true } } } } } }),
    ]);
    return { total, withPushToken: withToken, inboxOnly: total - withToken };
  }

  async sendCampaign(campaignId: string) {
    const c = await this.prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    if (!['draft', 'scheduled'].includes(c.status)) return c;
    await this.prisma.campaign.update({ where: { id: c.id }, data: { status: 'sending', startedAt: new Date() } });
    const users = await this.prisma.user.findMany({ where: this.segmentWhere(c.segment as Segment), select: { id: true } });
    let sent = 0;
    for (const u of users) {
      const n = await this.prisma.userNotification.create({ data: { userId: u.id, campaignId: c.id, type: 'campaign', title: c.title, body: c.body, deeplink: c.deeplink, channelId: 'system' } });
      await this.queue.add('deliver', { notificationId: n.id }, { attempts: 3, backoff: { type: 'fixed', delay: 120_000 }, removeOnComplete: 1000, removeOnFail: 5000 });
      sent++;
    }
    return this.prisma.campaign.update({ where: { id: c.id }, data: { status: 'finished', finishedAt: new Date(), audienceSize: users.length, sentCount: sent } });
  }

  /** Создать уведомление конкретному пользователю (напоминания, системные, тест из админки) */
  async notifyUser(userId: string, type: string, title: string, body: string, opts: { deeplink?: string; channelId?: string } = {}) {
    const n = await this.prisma.userNotification.create({ data: { userId, type, title, body, deeplink: opts.deeplink, channelId: opts.channelId ?? 'system' } });
    await this.queue.add('deliver', { notificationId: n.id }, { attempts: 3, backoff: { type: 'fixed', delay: 120_000 }, removeOnComplete: 1000 });
    return n;
  }

  /** Доставка одного уведомления по всем валидным токенам пользователя (вызывается воркером) */
  async deliver(notificationId: string) {
    const n = await this.prisma.userNotification.findUnique({ where: { id: notificationId } });
    if (!n) return;
    const tokens = await this.prisma.pushToken.findMany({ where: { userId: n.userId, isValid: true } });
    const active = this.transports.filter((t) => t.isConfigured());
    if (!tokens.length || !active.length) {
      await this.prisma.userNotification.update({ where: { id: n.id }, data: { pushStatus: 'inbox_only' } });
      return;
    }
    let delivered = false;
    let lastProvider: string | undefined;
    for (const tk of tokens) {
      const tr = active.find((t) => t.provider === tk.provider);
      if (!tr) continue;
      // Тексты кампаний не содержат ПДн и передаются как notification; напоминания — data-only
      const isCampaign = n.type === 'campaign';
      const r = await tr.send({
        token: tk.token, channelId: n.channelId,
        title: isCampaign ? n.title : undefined, body: isCampaign ? n.body : undefined,
        data: { t: n.type, nid: n.id, ...(n.deeplink ? { dl: n.deeplink } : {}) },
      });
      lastProvider = tr.provider;
      if (r.ok) delivered = true;
      else if (r.invalidToken) await this.prisma.pushToken.update({ where: { id: tk.id }, data: { isValid: false, failCount: { increment: 1 } } });
      else await this.prisma.pushToken.update({ where: { id: tk.id }, data: { failCount: { increment: 1 } } });
    }
    await this.prisma.userNotification.update({ where: { id: n.id }, data: { pushStatus: delivered ? 'sent' : 'failed', pushProvider: lastProvider } });
    if (!delivered) throw new Error('push delivery failed'); // BullMQ повторит (2 повтора, как в ТЗ §2.11.3)
  }

  // ------------------------------------------------------------ планировщики ----

  /** Каждую минуту: запуск запланированных кампаний */
  @Cron(CronExpression.EVERY_MINUTE)
  async runScheduledCampaigns() {
    if (!env.cronEnabled) return;
    const due = await this.prisma.campaign.findMany({ where: { status: 'scheduled', scheduledAt: { lte: new Date() } } });
    for (const c of due) await this.sendCampaign(c.id).catch((e) => this.log.error(`campaign ${c.id}: ${e.message}`));
  }

  /** Каждую минуту: удалённый контур напоминаний о лекарствах (локальный контур — в приложении) */
  @Cron(CronExpression.EVERY_MINUTE)
  async medicationReminders() {
    if (!env.cronEnabled) return;
    const now = new Date();
    const due = await this.prisma.medAdministration.findMany({
      where: { status: { in: ['pending', 'snoozed'] }, remindedAt: null, scheduledAt: { lte: new Date(now.getTime() + 60_000), gte: new Date(now.getTime() - 10 * 60_000) } },
      include: { course: { include: { pet: true } } },
      take: 500,
    });
    for (const a of due) {
      await this.prisma.medAdministration.update({ where: { id: a.id }, data: { remindedAt: now } });
      // v0.2.0: у питомца может не быть владельца — напоминание некому отправить
      if (!a.course.pet.ownerUserId) continue;
      // Текст без названия препарата и клички — приложение подставит их из локальной БД
      await this.notifyUser(a.course.pet.ownerUserId, 'med_reminder', 'Напоминание о приёме лекарства', 'Пора дать лекарство питомцу', { deeplink: `hwp://health/meds/${a.courseId}`, channelId: a.course.isCritical ? 'health_critical' : 'health_reminder' });
    }
  }

  /** Ежедневно в 09:00 по Екатеринбургу (04:00 UTC): прививки за −7, −3, −1, 0 дней */
  @Cron('0 4 * * *')
  async vaccinationReminders() {
    if (!env.cronEnabled) return;
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    for (const off of [7, 3, 1, 0]) {
      const day = new Date(today.getTime() + off * 86_400_000);
      const list = await this.prisma.petVaccination.findMany({ where: { status: 'planned', plannedDate: day, NOT: { remindedOffsets: { has: off } } }, include: { pet: true } });
      for (const v of list) {
        await this.prisma.petVaccination.update({ where: { id: v.id }, data: { remindedOffsets: { push: off } } });
        if (!v.pet.ownerUserId) continue; // v0.2.0: питомец без владельца
        const when = off === 0 ? 'сегодня' : off === 1 ? 'завтра' : `через ${off} дн.`;
        await this.notifyUser(v.pet.ownerUserId, 'vaccination_reminder', 'Скоро прививка', `Плановая вакцинация ${when}`, { deeplink: `hwp://health/vaccinations/${v.id}`, channelId: 'health_reminder' });
      }
    }
  }
}
