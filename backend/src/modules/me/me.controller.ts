import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import * as calc from '../../domain/pet-calc';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { SignedUrlService } from '../storage/signed-url.service'; // v0.2.0 ДОБАВЛЕНО

const UUID = new ParseUUIDPipe();

/**
 * Профиль и данные текущего пользователя (/api/v1/me/...): онбординг, настройки, согласия,
 * сессии, push-токены, центр уведомлений, экран «Сегодня», расходы, «Моя клиника», симптом-чекер.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этапы 2.7 и 2.10):
 *  - ДОБАВЛЕНО (2.7): зависимость SignedUrlService. В БД аватары хранятся как ключи файлов, поэтому профиль (profileView: поле avatarUrl)
 *    и экран «Сегодня» (pet.avatarUrl) теперь отдают подписанные ссылки (стабильные в течение часа — см. signed-url.service.ts).
 *  - ИЗМЕНЕНО (2.10): today() — отменённые кормления (FeedingLog.cancelledAt) не входят в счётчик feeding.done.
 *  - Остальное без изменений.
 */
@ApiTags('me')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('me')
export class MeController {
  constructor(private prisma: PrismaService, private crypto: CryptoService, private auth: AuthService, private audit: AuditService, private urls: SignedUrlService) {}

  @Get()
  async me(@CurrentUser() u: UserPrincipal) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.sub }, include: { settings: true } });
    return this.profileView(user);
  }

  profileView(user: any) {
    return {
      id: user.id, email: this.crypto.decrypt(user.emailEnc), displayName: user.displayName,
      firstName: this.crypto.decrypt(user.firstNameEnc), lastName: this.crypto.decrypt(user.lastNameEnc), middleName: this.crypto.decrypt(user.middleNameEnc),
      avatarUrl: this.urls.signStable(user.avatarUrl), // v0.2.0 ДОБАВЛЕНО
      birthYear: user.birthYear, sex: user.sex, locale: user.locale, timezone: user.timezone, regionCode: user.regionCode, unitsSystem: user.unitsSystem,
      experienceLevel: user.experienceLevel, goals: user.goals, onboardingCompleted: !!user.onboardingCompletedAt, status: user.status,
      storageUsedBytes: Number(user.storageUsedBytes), storageQuotaBytes: Number(user.storageQuotaBytes), settings: user.settings,
    };
  }

  @Patch()
  async update(@CurrentUser() u: UserPrincipal, @Body() b: any) {
    if (b.birthYear && new Date().getFullYear() - b.birthYear < 18) throw new BadRequestException({ code: 'user.age', message: 'Сервис доступен с 18 лет' });
    const user = await this.prisma.user.update({
      where: { id: u.sub },
      data: {
        displayName: b.displayName, firstNameEnc: b.firstName !== undefined ? this.crypto.encrypt(b.firstName) : undefined, lastNameEnc: b.lastName !== undefined ? this.crypto.encrypt(b.lastName) : undefined,
        middleNameEnc: b.middleName !== undefined ? this.crypto.encrypt(b.middleName) : undefined, birthYear: b.birthYear, sex: b.sex, locale: b.locale, timezone: b.timezone,
        regionCode: b.regionCode, unitsSystem: b.unitsSystem, experienceLevel: b.experienceLevel, goals: b.goals,
      },
      include: { settings: true },
    });
    return this.profileView(user);
  }

  /**
   * Завершение онбординга (шаги «Опыт» и «Владелец», ТЗ §2.2). Питомец создаётся отдельно через POST /pets.
   * Возвращает 10 recovery-кодов — показываются пользователю ОДИН раз.
   */
  @Post('onboarding')
  async onboarding(@CurrentUser() u: UserPrincipal, @Body() b: { experienceLevel: string; goals: string[]; firstName: string; lastName: string; middleName?: string; sex?: 'male' | 'female'; birthYear: number; regionCode?: string; displayName?: string }) {
    if (!b.firstName || !b.lastName || !b.birthYear || !b.experienceLevel) throw new BadRequestException({ code: 'onboarding.required', message: 'Заполните обязательные поля' });
    if (new Date().getFullYear() - b.birthYear < 18) throw new BadRequestException({ code: 'user.age', message: 'Регистрация доступна только с 18 лет' });
    const existing = await this.prisma.user.findUniqueOrThrow({ where: { id: u.sub } });
    await this.prisma.user.update({
      where: { id: u.sub },
      data: {
        experienceLevel: b.experienceLevel, goals: b.goals ?? [], firstNameEnc: this.crypto.encrypt(b.firstName), lastNameEnc: this.crypto.encrypt(b.lastName),
        middleNameEnc: this.crypto.encrypt(b.middleName), sex: b.sex, birthYear: b.birthYear, regionCode: b.regionCode, displayName: b.displayName ?? b.firstName,
        onboardingCompletedAt: existing.onboardingCompletedAt ?? new Date(),
      },
    });
    const codes = existing.onboardingCompletedAt ? null : await this.auth.generateRecoveryCodes(u.sub);
    return { ok: true, recoveryCodes: codes };
  }

  // ---------------------------------------------------------------- настройки и согласия
  @Get('settings')
  settings(@CurrentUser() u: UserPrincipal) {
    return this.prisma.userSettings.upsert({ where: { userId: u.sub }, create: { userId: u.sub }, update: {} });
  }

  @Patch('settings')
  async updSettings(@CurrentUser() u: UserPrincipal, @Body() b: any, @ClientIp() ip: string) {
    const allowed = ['activePetId', 'theme', 'quietHoursEnabled', 'quietHoursStart', 'quietHoursEnd', 'pushEnabled', 'marketingPushOptIn', 'analyticsOptIn', 'crossBorderPushOptIn', 'biometricLock'];
    const data = Object.fromEntries(Object.entries(b).filter(([k]) => allowed.includes(k)));
    const prev = await this.prisma.userSettings.findUnique({ where: { userId: u.sub } });
    // Изменение согласий фиксируется в журнале (ТЗ §5.4)
    const consentMap: Record<string, string> = { marketingPushOptIn: 'marketing', analyticsOptIn: 'analytics', crossBorderPushOptIn: 'cross_border_push' };
    for (const [k, doc] of Object.entries(consentMap)) {
      if (k in data && prev && (prev as any)[k] !== data[k]) {
        await this.prisma.userConsent.create({ data: { userId: u.sub, docType: doc, docVersion: '1.0', action: data[k] ? 'granted' : 'withdrawn', ip, source: 'app' } });
      }
    }
    if (data.crossBorderPushOptIn === false) {
      // Отзыв трансграничного согласия → токены FCM/HMS удаляются (ТЗ §5.5)
      await this.prisma.pushToken.deleteMany({ where: { userId: u.sub, provider: { in: ['fcm', 'hms'] } } });
    }
    return this.prisma.userSettings.upsert({ where: { userId: u.sub }, create: { userId: u.sub, ...data }, update: data });
  }

  @Get('consents')
  consents(@CurrentUser() u: UserPrincipal) {
    return this.prisma.userConsent.findMany({ where: { userId: u.sub }, orderBy: { occurredAt: 'desc' } });
  }

  // ---------------------------------------------------------------- сессии
  @Get('sessions')
  async sessions(@CurrentUser() u: UserPrincipal) {
    const s = await this.prisma.authSession.findMany({ where: { userId: u.sub, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { issuedAt: 'desc' } });
    return s.map((x) => ({ id: x.id, issuedAt: x.issuedAt, ip: x.ip, userAgent: x.userAgent, current: x.id === u.sid }));
  }

  @Delete('sessions/:sid')
  async revoke(@CurrentUser() u: UserPrincipal, @Param('sid', UUID) sid: string) {
    await this.prisma.authSession.updateMany({ where: { id: sid, userId: u.sub }, data: { revokedAt: new Date(), revokeReason: 'user_revoked' } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- push
  /** Регистрация push-токена устройства (RuStore / FCM / HMS). Вызывается приложением после получения токена. */
  @Post('devices/push-token')
  async pushToken(@CurrentUser() u: UserPrincipal, @Body() b: { installId: string; provider: 'rustore' | 'fcm' | 'hms'; token: string; appFlavor?: string; appVersion?: string; model?: string; osVersion?: string }) {
    if (!b.installId || !b.token || !b.provider) throw new BadRequestException({ code: 'push.invalid', message: 'installId, provider и token обязательны' });
    const settings = await this.prisma.userSettings.findUnique({ where: { userId: u.sub } });
    if (['fcm', 'hms'].includes(b.provider) && !settings?.crossBorderPushOptIn) {
      return { ok: false, reason: 'cross_border_consent_required' }; // без согласия FCM/HMS не используются (ТЗ §5.5)
    }
    const device = await this.prisma.userDevice.upsert({
      where: { userId_installId: { userId: u.sub, installId: b.installId } },
      create: { userId: u.sub, installId: b.installId, appFlavor: b.appFlavor, appVersion: b.appVersion, model: b.model, osVersion: b.osVersion, rustorePushAvailable: b.provider === 'rustore' },
      update: { lastSeenAt: new Date(), appFlavor: b.appFlavor, appVersion: b.appVersion, rustorePushAvailable: b.provider === 'rustore' ? true : undefined },
    });
    await this.prisma.pushToken.upsert({ where: { token: b.token }, create: { deviceId: device.id, userId: u.sub, provider: b.provider, token: b.token }, update: { deviceId: device.id, userId: u.sub, isValid: true, failCount: 0 } });
    return { ok: true };
  }

  /** Центр уведомлений + fallback-доставка: приложение опрашивает since=<ISO> и показывает новые локально */
  @Get('notifications')
  async inbox(@CurrentUser() u: UserPrincipal, @Query('since') since?: string, @Query('limit') limit = '50') {
    const items = await this.prisma.userNotification.findMany({
      where: { userId: u.sub, ...(since ? { createdAt: { gt: new Date(since) } } : {}) }, orderBy: { createdAt: 'desc' }, take: Math.min(Number(limit) || 50, 200),
    });
    const unread = await this.prisma.userNotification.count({ where: { userId: u.sub, readAt: null } });
    return { items, unread, serverTime: new Date().toISOString() };
  }

  /** ACK доставки (≤60 с по ТЗ §2.11.3) и отметка прочтения/открытия */
  @Post('notifications/ack')
  async ack(@CurrentUser() u: UserPrincipal, @Body() b: { ids: string[]; read?: boolean }) {
    const now = new Date();
    const items = await this.prisma.userNotification.findMany({ where: { id: { in: b.ids ?? [] }, userId: u.sub } });
    for (const n of items) {
      await this.prisma.userNotification.update({ where: { id: n.id }, data: { deliveredAt: n.deliveredAt ?? now, readAt: b.read ? n.readAt ?? now : undefined } });
      if (n.campaignId && !n.deliveredAt) await this.prisma.campaign.update({ where: { id: n.campaignId }, data: { deliveredCount: { increment: 1 } } });
      if (n.campaignId && b.read && !n.readAt) await this.prisma.campaign.update({ where: { id: n.campaignId }, data: { openedCount: { increment: 1 } } });
    }
    return { ok: true };
  }

  // ---------------------------------------------------------------- экран «Сегодня»
  /** Сводка на сегодня по всем активным питомцам: приёмы лекарств, прививки ±7 дней, кормления, вес */
  @Get('today')
  async today(@CurrentUser() u: UserPrincipal) {
    const pets = await this.prisma.pet.findMany({ where: { deletedAt: null, archivedAt: null, OR: [{ ownerUserId: u.sub }, { members: { some: { userId: u.sub, status: 'active' } } }] }, include: { breed: true } });
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86_400_000);
    const week = new Date(start.getTime() + 8 * 86_400_000);
    const result = [];
    for (const p of pets) {
      const [meds, vacc, feedings, lastWeight, plan] = await Promise.all([
        this.prisma.medAdministration.findMany({ where: { petId: p.id, scheduledAt: { gte: start, lt: end } }, include: { course: { include: { medication: true } } }, orderBy: { scheduledAt: 'asc' } }),
        this.prisma.petVaccination.findMany({ where: { petId: p.id, status: { in: ['planned', 'overdue'] }, plannedDate: { lt: week } }, orderBy: { plannedDate: 'asc' } }),
        this.prisma.feedingLog.count({ where: { petId: p.id, fedAt: { gte: start }, cancelledAt: null } }), // v0.2.0 ИЗМЕНЕНО (2.10): без отменённых
        this.prisma.petWeightLog.findFirst({ where: { petId: p.id }, orderBy: { measuredAt: 'desc' } }),
        this.prisma.nutritionPlan.findFirst({ where: { petId: p.id, isActive: true } }),
      ]);
      const ageM = calc.ageMonths(p.birthDate);
      const weighEvery = p.lifeStage === 'puppy' ? 7 : p.lifeStage === 'senior' ? 15 : 30;
      result.push({
        pet: { id: p.id, name: p.name, breed: p.breed.nameRu, lifeStage: p.lifeStage, sizeClass: p.sizeClass, ageMonths: ageM, avatarUrl: this.urls.signStable(p.avatarUrl), currentWeightKg: p.currentWeightKg ? Number(p.currentWeightKg) : null },
        medications: meds.map((m) => ({ id: m.id, scheduledAt: m.scheduledAt, status: m.status, name: m.course.medication?.name ?? m.course.customName, dose: `${Number(m.course.doseValue)} ${m.course.doseUnit}`, isCritical: m.course.isCritical })),
        vaccinations: vacc.map((v) => ({ id: v.id, title: v.title, plannedDate: v.plannedDate, status: v.status })),
        feeding: { done: feedings, planned: plan?.mealsPerDay ?? calc.mealsPerDay(ageM, p.lifeStage as any, p.sizeClass as any), gramsPerMeal: plan?.gramsPerMeal ?? null },
        weighDue: !lastWeight || Date.now() - lastWeight.measuredAt.getTime() > weighEvery * 86_400_000,
      });
    }
    return { date: start.toISOString().slice(0, 10), pets: result };
  }

  // ---------------------------------------------------------------- расходы
  @Get('expenses')
  async expenses(@CurrentUser() u: UserPrincipal, @Query('petId') petId?: string, @Query('from') from?: string) {
    const items = await this.prisma.expense.findMany({ where: { userId: u.sub, ...(petId ? { petId } : {}), ...(from ? { spentOn: { gte: new Date(from) } } : {}) }, include: { category: true, pet: { select: { id: true, name: true } } }, orderBy: { spentOn: 'desc' }, take: 500 });
    const total = items.reduce((s, e) => s + Number(e.amount), 0);
    return { items: items.map((e) => ({ ...e, amount: Number(e.amount) })), total };
  }

  @Post('expenses')
  async addExpense(@CurrentUser() u: UserPrincipal, @Body() b: { petId?: string; categoryId: string; amount: number; spentOn?: string; title?: string; visibility?: string }) {
    if (!(b.amount > 0)) throw new BadRequestException({ code: 'expense.amount', message: 'Сумма должна быть больше 0' });
    if (b.petId) {
      const pet = await this.prisma.pet.findFirst({ where: { id: b.petId, OR: [{ ownerUserId: u.sub }, { members: { some: { userId: u.sub } } }] } });
      if (!pet) throw new BadRequestException({ code: 'pet.forbidden', message: 'Нет доступа к питомцу' });
    }
    const e = await this.prisma.expense.create({ data: { userId: u.sub, petId: b.petId, categoryId: b.categoryId, amount: b.amount, spentOn: b.spentOn ? new Date(b.spentOn) : new Date(), title: b.title, visibility: b.visibility ?? 'private' }, include: { category: true } });
    return { ...e, amount: Number(e.amount) };
  }

  @Delete('expenses/:eid')
  async delExpense(@CurrentUser() u: UserPrincipal, @Param('eid', UUID) eid: string) {
    await this.prisma.expense.deleteMany({ where: { id: eid, userId: u.sub } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- «Моя клиника» (≤5)
  @Get('clinics')
  myClinics(@CurrentUser() u: UserPrincipal) {
    return this.prisma.userClinic.findMany({ where: { userId: u.sub }, orderBy: { createdAt: 'asc' } });
  }

  @Post('clinics')
  async addClinic(@CurrentUser() u: UserPrincipal, @Body() b: { name: string; phone: string; address?: string; is24h?: boolean; note?: string }) {
    if ((await this.prisma.userClinic.count({ where: { userId: u.sub } })) >= 5) throw new BadRequestException({ code: 'quota.my_clinics', message: 'Можно сохранить до 5 клиник' });
    if (!b.name || !b.phone) throw new BadRequestException({ code: 'clinic.required', message: 'Название и телефон обязательны' });
    return this.prisma.userClinic.create({ data: { userId: u.sub, name: b.name, phone: b.phone, address: b.address, is24h: !!b.is24h, note: b.note } });
  }

  @Delete('clinics/:cid')
  async delClinic(@CurrentUser() u: UserPrincipal, @Param('cid', UUID) cid: string) {
    await this.prisma.userClinic.deleteMany({ where: { id: cid, userId: u.sub } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- симптом-чекер
  @Post('symptom-check')
  async symptomCheck(@CurrentUser() u: UserPrincipal, @Body() b: { petId?: string; symptomCodes: string[]; durationDays?: number }) {
    const symptoms = await this.prisma.symptom.findMany({ where: { code: { in: b.symptomCodes ?? [] } } });
    if (!symptoms.length) throw new BadRequestException({ code: 'triage.empty', message: 'Выберите хотя бы один симптом' });
    let stage: calc.LifeStage = 'adult';
    let ageM = 36;
    if (b.petId) {
      const pet = await this.prisma.pet.findFirst({ where: { id: b.petId, OR: [{ ownerUserId: u.sub }, { members: { some: { userId: u.sub } } }] } });
      if (pet) { stage = pet.lifeStage as calc.LifeStage; ageM = calc.ageMonths(pet.birthDate); }
    }
    const urgency = calc.triage(symptoms.map((s) => ({ baseUrgency: s.baseUrgency as calc.Urgency, isRedFlag: s.isRedFlag })), b.durationDays ?? 1, stage, ageM);
    const ADVICE: Record<calc.Urgency, string> = {
      red: 'ЭКСТРЕННО: немедленно обратитесь в круглосуточную ветклинику. Нажмите SOS, чтобы позвонить.',
      orange: 'Обратитесь к ветеринару в течение 24 часов. Добавьте визит в календарь.',
      yellow: 'Наблюдайте за состоянием. Мы напомним проверить самочувствие через 24 часа.',
      green: 'Похоже на ситуацию для домашнего ухода. Следите за питомцем и изучите рекомендации.',
    };
    const advice = [ADVICE[urgency], ...symptoms.map((s) => s.adviceRu).filter(Boolean)].join('\n');
    const check = await this.prisma.symptomCheck.create({ data: { userId: u.sub, petId: b.petId, symptomCodes: symptoms.map((s) => s.code), answers: { durationDays: b.durationDays ?? 1 }, urgency, adviceRu: advice } });
    return { ...check, redFlags: symptoms.filter((s) => s.isRedFlag).map((s) => s.nameRu), disclaimer: 'Сервис не оказывает ветеринарные услуги и не заменяет очный осмотр.' };
  }

  @Get('symptom-checks')
  history(@CurrentUser() u: UserPrincipal) {
    return this.prisma.symptomCheck.findMany({ where: { userId: u.sub }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  // ---------------------------------------------------------------- поддержка
  @Post('support')
  support(@CurrentUser() u: UserPrincipal, @Body() b: { subject: string; message: string }) {
    if (!b.subject || !b.message) throw new BadRequestException({ code: 'support.required', message: 'Тема и сообщение обязательны' });
    return this.prisma.supportTicket.create({ data: { userId: u.sub, subject: b.subject.slice(0, 200), message: b.message.slice(0, 5000) } });
  }

  @Get('support')
  tickets(@CurrentUser() u: UserPrincipal) {
    return this.prisma.supportTicket.findMany({ where: { userId: u.sub }, orderBy: { createdAt: 'desc' } });
  }

  // ---------------------------------------------------------------- удаление аккаунта
  /** Запрос удаления (ТЗ §5.7): grace 30 дней, вход отменяет. Подтверждение словом УДАЛИТЬ. */
  @Post('delete')
  async requestDeletion(@CurrentUser() u: UserPrincipal, @Body() b: { confirm: string }, @ClientIp() ip: string) {
    if (!['УДАЛИТЬ', 'DELETE'].includes(b.confirm)) throw new BadRequestException({ code: 'user.confirm', message: 'Введите слово УДАЛИТЬ' });
    const at = new Date(Date.now() + 30 * 86_400_000);
    await this.prisma.user.update({ where: { id: u.sub }, data: { status: 'pending_deletion', deletionRequestedAt: new Date(), deletionScheduledAt: at } });
    await this.prisma.authSession.updateMany({ where: { userId: u.sub, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'deletion_requested' } });
    await this.audit.user(u.sub, 'user.deletion_requested', 'user', u.sub, ip);
    return { ok: true, deletionScheduledAt: at };
  }
}
