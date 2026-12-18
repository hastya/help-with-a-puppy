import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { hash } from '@node-rs/argon2';
import { Queue } from 'bullmq';
import { ADMIN_ROLES, AdminAuthGuard, AdminPrincipal, CurrentAdmin, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PUSH_QUEUE, PushService, Segment } from '../push/push.service';

const UUID = new ParseUUIDPipe();

/**
 * Дашборд, аналитика, push-рассылки, команда, аудит, поддержка, состояние системы.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.3c-1), только раздел «команда» (GET/POST/PATCH /admin/team):
 *  - ИЗМЕНЕНО: допустимые роли = системные (ADMIN_ROLES) + коды из таблицы AdminRole (справочник «Роли сотрудников»). Раньше созданные в админке
 *    роли тихо отбрасывались и назначить их было нельзя. Неизвестная роль теперь даёт 400, нужна минимум одна роль (и при создании, и при правке).
 *  - ДОБАВЛЕНО: GET /admin/team дополнительно возвращает roleInfo (код, название, описание, права, isSystem); roles остался массивом кодов (теперь включает созданные роли).
 *  - ДОБАВЛЕНО: PATCH принимает accessUntil (null — бессрочно); запрещено снять с себя роль superadmin; дубль email даёт понятный 400 (раньше — 500).
 *  - Изменение ролей применяется к правам в JWT при следующем входе сотрудника (admin-auth.controller.ts: resolvePerms).
 *  - Остальные методы файла без изменений.
 */
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminMiscController {
  constructor(private prisma: PrismaService, private push: PushService, private audit: AuditService, private crypto: CryptoService, @InjectQueue(PUSH_QUEUE) private queue: Queue) {}

  // ------------------------------------------------------------------ дашборд (W-03)
  @Get('dashboard')
  async dashboard() {
    const now = Date.now();
    const d1 = new Date(now - 86_400_000), d7 = new Date(now - 7 * 86_400_000), d30 = new Date(now - 30 * 86_400_000);
    const [users, newUsers7, dau, mau, pets, byStage, bySize, openTickets, notif30, delivered30, campaigns, pendingDeletion] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { createdAt: { gte: d7 } } }),
      this.prisma.user.count({ where: { lastActiveAt: { gte: d1 } } }),
      this.prisma.user.count({ where: { lastActiveAt: { gte: d30 } } }),
      this.prisma.pet.count({ where: { deletedAt: null, archivedAt: null } }),
      this.prisma.pet.groupBy({ by: ['lifeStage'], where: { deletedAt: null }, _count: true }),
      this.prisma.pet.groupBy({ by: ['sizeClass'], where: { deletedAt: null }, _count: true }),
      this.prisma.supportTicket.count({ where: { status: { not: 'closed' } } }),
      this.prisma.userNotification.count({ where: { createdAt: { gte: d30 } } }),
      this.prisma.userNotification.count({ where: { createdAt: { gte: d30 }, deliveredAt: { not: null } } }),
      this.prisma.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 5 }),
      this.prisma.user.count({ where: { status: 'pending_deletion' } }),
    ]);
    const queue = await this.queue.getJobCounts('waiting', 'active', 'failed', 'delayed');
    return {
      users, newUsers7, dau, mau, pets, openTickets, pendingDeletion,
      petsByStage: Object.fromEntries(byStage.map((s) => [s.lifeStage, s._count])),
      petsBySize: Object.fromEntries(bySize.map((s) => [s.sizeClass, s._count])),
      notifications30: { total: notif30, delivered: delivered30, deliveryPct: notif30 ? Math.round((delivered30 / notif30) * 100) : null },
      pushQueue: queue, recentCampaigns: campaigns,
      services: { database: 'ok', redis: 'ok', rustorePush: this.push.transports.find((t) => t.provider === 'rustore')?.isConfigured() ? 'configured' : 'not_configured' },
    };
  }

  // ------------------------------------------------------------------ аналитика (W-35…W-37)
  /**
   * Агрегаты по дням. Популяционная статистика (породы/регионы) скрывает группы n<5 (ТЗ §5.3 suppression).
   * TODO prod: продуктовая аналитика из AppMetrica + ClickHouse; здесь — агрегаты из PostgreSQL.
   */
  @Get('analytics')
  @Roles('analyst', 'manager')
  async analytics(@Query('days') daysQ = '30') {
    const days = Math.min(Math.max(Number(daysQ) || 30, 7), 365);
    const since = new Date(Date.now() - days * 86_400_000);
    const q = (sql: string) => this.prisma.$queryRawUnsafe<any[]>(sql, since);
    const [registrations, petsCreated, sessions, weights, notifications, byBreed, byRegion, byStage] = await Promise.all([
      q(`SELECT to_char(date_trunc('day',"createdAt"),'YYYY-MM-DD') d, count(*)::int c FROM "User" WHERE "createdAt">=$1 GROUP BY 1 ORDER BY 1`),
      q(`SELECT to_char(date_trunc('day',"createdAt"),'YYYY-MM-DD') d, count(*)::int c FROM "Pet" WHERE "createdAt">=$1 GROUP BY 1 ORDER BY 1`),
      q(`SELECT to_char(date_trunc('day',"startedAt"),'YYYY-MM-DD') d, count(*)::int c, coalesce(sum("durationMin"),0)::int m FROM "TrainingSession" WHERE "startedAt">=$1 GROUP BY 1 ORDER BY 1`),
      q(`SELECT to_char(date_trunc('day',"createdAt"),'YYYY-MM-DD') d, count(*)::int c FROM "PetWeightLog" WHERE "createdAt">=$1 GROUP BY 1 ORDER BY 1`),
      q(`SELECT to_char(date_trunc('day',"createdAt"),'YYYY-MM-DD') d, count(*)::int sent, count("deliveredAt")::int delivered, count("readAt")::int opened FROM "UserNotification" WHERE "createdAt">=$1 GROUP BY 1 ORDER BY 1`),
      this.prisma.$queryRawUnsafe<any[]>(`SELECT b."nameRu" name, count(*)::int c FROM "Pet" p JOIN "Breed" b ON b.id=p."breedId" WHERE p."deletedAt" IS NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 15`),
      this.prisma.$queryRawUnsafe<any[]>(`SELECT coalesce("regionCode",'не указан') name, count(*)::int c FROM "User" WHERE "deletedAt" IS NULL GROUP BY 1 ORDER BY 2 DESC`),
      this.prisma.$queryRawUnsafe<any[]>(`SELECT "lifeStage" name, count(*)::int c FROM "Pet" WHERE "deletedAt" IS NULL GROUP BY 1`),
    ]);
    const suppress = (rows: any[]) => rows.map((r) => (r.c < 5 ? { ...r, c: null, suppressed: true } : r));
    return { days, registrations, petsCreated, trainingSessions: sessions, weightLogs: weights, notifications, petsByBreed: suppress(byBreed), usersByRegion: suppress(byRegion), petsByStage: byStage };
  }

  // ------------------------------------------------------------------ push-рассылки (W-32/W-33)
  @Get('campaigns')
  @Roles('manager', 'content', 'analyst')
  campaigns() {
    return this.prisma.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  @Get('campaigns/:id')
  @Roles('manager', 'content', 'analyst')
  async campaign(@Param('id', UUID) id: string) {
    const c = await this.prisma.campaign.findUniqueOrThrow({ where: { id } });
    return { ...c, audience: await this.push.audience(c.segment as Segment) };
  }

  /** Live-охват сегмента до сохранения */
  @Post('campaigns/audience')
  @Roles('manager', 'content')
  audiencePreview(@Body() b: { segment: Segment }) {
    return this.push.audience(b.segment ?? {});
  }

  @Post('campaigns')
  @Roles('manager', 'content')
  async createCampaign(@CurrentAdmin() a: AdminPrincipal, @Body() b: { name: string; title: string; body: string; deeplink?: string; segment?: Segment; scheduledAt?: string }) {
    this.validateCampaign(b);
    const c = await this.prisma.campaign.create({ data: { name: b.name, title: b.title, body: b.body, deeplink: b.deeplink, segment: (b.segment ?? {}) as any, scheduledAt: b.scheduledAt ? new Date(b.scheduledAt) : null, createdBy: a.email } });
    await this.audit.admin(a, 'campaign.create', 'campaign', c.id, { name: b.name });
    return c;
  }

  @Patch('campaigns/:id')
  @Roles('manager', 'content')
  async updateCampaign(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    const c = await this.prisma.campaign.findUniqueOrThrow({ where: { id } });
    if (!['draft', 'scheduled'].includes(c.status)) throw new BadRequestException({ code: 'campaign.locked', message: 'Отправленную рассылку нельзя изменить' });
    this.validateCampaign({ ...c, ...b });
    const upd = await this.prisma.campaign.update({ where: { id }, data: { name: b.name, title: b.title, body: b.body, deeplink: b.deeplink, segment: b.segment, scheduledAt: b.scheduledAt === null ? null : b.scheduledAt ? new Date(b.scheduledAt) : undefined } });
    await this.audit.admin(a, 'campaign.update', 'campaign', id, b);
    return upd;
  }

  /**
   * Отправка: сейчас (send) или по расписанию (schedule). При охвате >10 000 требуется
   * повторное подтверждение confirmLarge=true (двойное подтверждение по ТЗ W-32).
   */
  @Post('campaigns/:id/send')
  @Roles('manager')
  async send(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { mode: 'now' | 'schedule'; scheduledAt?: string; confirmLarge?: boolean }) {
    const c = await this.prisma.campaign.findUniqueOrThrow({ where: { id } });
    const aud = await this.push.audience(c.segment as Segment);
    if (aud.total === 0) throw new BadRequestException({ code: 'campaign.empty', message: 'В сегменте нет получателей' });
    if (aud.total > 10_000 && !b.confirmLarge) throw new BadRequestException({ code: 'campaign.confirm_large', message: `Охват ${aud.total} > 10 000 — подтвердите отправку повторно` });
    await this.audit.admin(a, 'campaign.send', 'campaign', id, { mode: b.mode, audience: aud.total });
    if (b.mode === 'schedule') {
      if (!b.scheduledAt || new Date(b.scheduledAt) < new Date()) throw new BadRequestException({ code: 'campaign.schedule', message: 'Укажите дату и время в будущем' });
      return this.prisma.campaign.update({ where: { id }, data: { status: 'scheduled', scheduledAt: new Date(b.scheduledAt), audienceSize: aud.total } });
    }
    return this.push.sendCampaign(id);
  }

  @Post('campaigns/:id/cancel')
  @Roles('manager')
  async cancel(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string) {
    await this.audit.admin(a, 'campaign.cancel', 'campaign', id);
    return this.prisma.campaign.update({ where: { id }, data: { status: 'cancelled' } });
  }

  /** Тестовая отправка на один аккаунт (по email) перед массовой рассылкой */
  @Post('campaigns/:id/test')
  @Roles('manager', 'content')
  async test(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { email: string }) {
    const c = await this.prisma.campaign.findUniqueOrThrow({ where: { id } });
    const u = await this.prisma.user.findUnique({ where: { emailHash: this.crypto.hmac(CryptoService.normalizeEmail(b.email ?? '')) } });
    if (!u) throw new BadRequestException({ code: 'user.not_found', message: 'Пользователь с таким email не найден' });
    await this.push.notifyUser(u.id, 'campaign_test', `[ТЕСТ] ${c.title}`, c.body, { deeplink: c.deeplink ?? undefined });
    await this.audit.admin(a, 'campaign.test', 'campaign', id);
    return { ok: true };
  }

  private validateCampaign(b: { name?: string; title?: string; body?: string }) {
    if (!b.name || !b.title || !b.body) throw new BadRequestException({ code: 'campaign.required', message: 'Название, заголовок и текст обязательны' });
    if (b.title.length > 65 || b.body.length > 240) throw new BadRequestException({ code: 'campaign.length', message: 'Заголовок ≤65 символов, текст ≤240 символов' });
    // Валидатор «payload без ПДн» (ТЗ W-30): запрещены email и телефоны в тексте
    if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(b.body + b.title) || /\+?\d[\d\s()-]{9,}/.test(b.body + b.title)) throw new BadRequestException({ code: 'campaign.pii', message: 'Текст push не должен содержать email или телефоны' });
  }

  // ------------------------------------------------------------------ команда (W-47/48)

  /** v0.2.0 ДОБАВЛЕНО (3.3c-1): коды ролей, которые можно назначить: системные + созданные в справочнике AdminRole */
  private async roleCodes(): Promise<string[]> {
    const rows = await this.prisma.adminRole.findMany({ select: { code: true } });
    return [...new Set([...(ADMIN_ROLES as readonly string[]), ...rows.map((r) => r.code)])];
  }

  /** v0.2.0 ДОБАВЛЕНО (3.3c-1): проверка списка ролей — без тихого отбрасывания, минимум одна роль */
  private async cleanRoles(input: unknown): Promise<string[]> {
    const list = Array.isArray(input) ? input.map(String) : [];
    const allowed = new Set(await this.roleCodes());
    const unknown = list.filter((r) => !allowed.has(r));
    if (unknown.length) throw new BadRequestException({ code: 'team.roles_unknown', message: `Неизвестные роли: ${unknown.join(', ')}` });
    const roles = [...new Set(list)];
    if (!roles.length) throw new BadRequestException({ code: 'team.roles', message: 'Выберите хотя бы одну роль' });
    return roles;
  }

  @Get('team')
  @Roles('superadmin')
  async team() {
    const [list, dbRoles] = await Promise.all([
      this.prisma.adminUser.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.adminRole.findMany({ orderBy: { code: 'asc' } }),
    ]);
    const system = ADMIN_ROLES as readonly string[];
    const byCode = new Map(dbRoles.map((r) => [r.code, r]));
    const codes = [...system, ...dbRoles.map((r) => r.code).filter((c) => !system.includes(c))];
    return {
      roles: codes,
      // v0.2.0 ДОБАВЛЕНО (3.3c-1): название, описание и права каждой роли для формы назначения
      roleInfo: codes.map((code) => {
        const r = byCode.get(code);
        return { code, nameRu: r?.nameRu ?? null, description: r?.description ?? null, permissions: r?.permissions ?? [], isSystem: system.includes(code) || !!r?.isSystem };
      }),
      items: list.map(({ passwordHash, totpSecret, ...r }) => r),
    };
  }

  @Post('team')
  @Roles('superadmin')
  async addAdmin(@CurrentAdmin() a: AdminPrincipal, @Body() b: { email: string; fullName: string; roles: string[]; password: string; accessUntil?: string }) {
    if (!b.email || !b.fullName || !b.password || b.password.length < 10) throw new BadRequestException({ code: 'team.required', message: 'Email, ФИО и пароль (≥10 символов) обязательны' });
    const roles = await this.cleanRoles(b.roles); // v0.2.0 ИЗМЕНЕНО (3.3c-1)
    const email = b.email.trim().toLowerCase();
    if (await this.prisma.adminUser.findUnique({ where: { email } })) throw new BadRequestException({ code: 'team.email_exists', message: 'Сотрудник с таким email уже есть' });
    const r = await this.prisma.adminUser.create({ data: { email, fullName: b.fullName, roles, passwordHash: await hash(b.password), accessUntil: b.accessUntil ? new Date(b.accessUntil) : null } });
    await this.audit.admin(a, 'team.create', 'admin', r.id, { email: r.email, roles });
    return { id: r.id };
  }

  @Patch('team/:id')
  @Roles('superadmin')
  async updAdmin(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { roles?: string[]; isActive?: boolean; fullName?: string; resetTotp?: boolean; password?: string; accessUntil?: string | null }) {
    if (id === a.sub && b.isActive === false) throw new BadRequestException({ code: 'team.self', message: 'Нельзя деактивировать самого себя' });
    const data: any = { isActive: b.isActive, fullName: b.fullName };
    if (b.roles !== undefined) {
      const roles = await this.cleanRoles(b.roles); // v0.2.0 ИЗМЕНЕНО (3.3c-1)
      if (id === a.sub && a.roles.includes('superadmin') && !roles.includes('superadmin')) throw new BadRequestException({ code: 'team.self_role', message: 'Нельзя снять с себя роль суперадминистратора' });
      data.roles = roles;
    }
    if (b.accessUntil !== undefined) data.accessUntil = b.accessUntil ? new Date(b.accessUntil) : null; // v0.2.0 ДОБАВЛЕНО (3.3c-1)
    if (b.resetTotp) Object.assign(data, { totpEnabled: false, totpSecret: null });
    if (b.password) data.passwordHash = await hash(b.password);
    await this.prisma.adminUser.update({ where: { id }, data });
    await this.audit.admin(a, 'team.update', 'admin', id, { ...b, password: b.password ? '***' : undefined });
    return { ok: true };
  }

  // ------------------------------------------------------------------ аудит (W-49)
  @Get('audit')
  @Roles('superadmin', 'manager')
  async auditLog(@Query('entityType') entityType?: string, @Query('entityId') entityId?: string, @Query('action') action?: string, @Query('page') page = '1') {
    const take = 50;
    const where = { ...(entityType ? { entityType } : {}), ...(entityId ? { entityId } : {}), ...(action ? { action: { contains: action } } : {}) };
    const [items, total] = await Promise.all([this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (Math.max(Number(page), 1) - 1) * take, take }), this.prisma.auditLog.count({ where })]);
    return { items, total, page: Number(page), pageSize: take };
  }

  // ------------------------------------------------------------------ поддержка (W-41/42)
  @Get('support')
  @Roles('support', 'manager')
  async tickets(@Query('status') status?: string) {
    const items = await this.prisma.supportTicket.findMany({ where: status ? { status } : {}, include: { user: { select: { id: true, displayName: true, emailMasked: true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
    return items;
  }

  @Patch('support/:id')
  @Roles('support', 'manager')
  async reply(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { reply?: string; status?: string }) {
    const t = await this.prisma.supportTicket.update({ where: { id }, data: { reply: b.reply, status: b.status ?? (b.reply ? 'closed' : undefined), repliedBy: a.email } });
    if (b.reply) await this.push.notifyUser(t.userId, 'system', 'Ответ поддержки', 'Поддержка ответила на ваше обращение', { deeplink: 'hwp://settings/support' });
    await this.audit.admin(a, 'support.reply', 'support_ticket', id);
    return t;
  }

  // ------------------------------------------------------------------ система (W-55/56)
  @Get('system/jobs')
  @Roles('superadmin')
  async jobs() {
    const [counts, failed] = await Promise.all([this.queue.getJobCounts(), this.queue.getFailed(0, 20)]);
    return { counts, failed: failed.map((j) => ({ id: j.id, name: j.name, failedReason: j.failedReason, attemptsMade: j.attemptsMade, timestamp: j.timestamp })) };
  }
}
