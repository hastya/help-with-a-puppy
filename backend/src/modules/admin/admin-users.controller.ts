import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin, Perm, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import * as calc from '../../domain/pet-calc';
import { PrismaService } from '../../prisma/prisma.service';
import { PetsService } from '../pets/pets.service';
import { PushService } from '../push/push.service';
import { SignedUrlService } from '../storage/signed-url.service'; // v0.2.0 ДОБАВЛЕНО (3.2a)

const UUID = new ParseUUIDPipe();

/**
 * Пользователи и их питомцы в админке (W-04…W-08).
 *  - ПДн в списках и карточке МАСКИРОВАНЫ. Раскрытие — POST /admin/users/:id/unmask с причиной,
 *    доступно ролям superadmin/support/manager и пишется в аудит (ТЗ §6.1, право pii.unmask).
 *  - Менеджер может корректировать данные профиля и питомца, план и рекомендации по дрессировке.
 *  - «Моя клиника» пользователя в админке НЕ показывается (ТЗ §2.6.6).
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этапы 2.3 и 3.2a):
 *  - ДОБАВЛЕНО (2.3): декоратор @Perm(...) у каждого метода, чтобы роли, созданные в админке, могли работать с ними
 *    (guard пропускает, если выполнена роль ИЛИ право). Права: users.read / users.edit / users.pii, pets.read / pets.edit, training.edit.
 *    Старые @Roles оставлены без изменений — системные роли работают как раньше.
 *  - ИЗМЕНЕНО (2.3): addRec() — push-уведомление владельцу отправляется только если владелец есть
 *    (Pet.ownerUserId теперь необязателен; раньше значение передавалось без проверки, это нарушало типы).
 *  - ИЗМЕНЕНО (3.2a): GET users/:id дополнительно отдаёт avatarUrl (подписанная ссылка, стабильная в течение часа), blockedAt и blockedReason —
 *    они нужны вкладке «Управление» в карточке пользователя. Добавлена зависимость SignedUrlService.
 *  - Остальная логика без изменений. Новые возможности админа — в admin-users-v020.controller.ts.
 */
@ApiTags('admin-users')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminUsersController {
  constructor(private prisma: PrismaService, private crypto: CryptoService, private audit: AuditService, private pets: PetsService, private push: PushService, private urls: SignedUrlService) {}

  @Get('users')
  @Roles('manager', 'support', 'analyst')
  @Perm('users.read') // v0.2.0 ДОБАВЛЕНО
  async users(@Query('q') q?: string, @Query('status') status?: string, @Query('page') page = '1', @Query('pageSize') pageSize = '25') {
    const take = Math.min(Number(pageSize) || 25, 100);
    const skip = (Math.max(Number(page) || 1, 1) - 1) * take;
    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (status) where.status = status as any;
    if (q?.trim()) {
      // ФИО и email зашифрованы → поиск по точному email (HMAC), по отображаемому имени, кличке питомца или id
      const s = q.trim();
      where.OR = [
        ...(s.includes('@') ? [{ emailHash: this.crypto.hmac(CryptoService.normalizeEmail(s)) }] : []),
        { displayName: { contains: s, mode: 'insensitive' } },
        { pets: { some: { name: { contains: s, mode: 'insensitive' } } } },
        ...(/^[0-9a-f-]{36}$/i.test(s) ? [{ id: s }] : []),
      ];
    }
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, include: { _count: { select: { pets: true, devices: true } } } }),
      this.prisma.user.count({ where }),
    ]);
    return {
      total, page: Number(page), pageSize: take,
      items: items.map((u) => ({ id: u.id, emailMasked: u.emailMasked, displayName: u.displayName, regionCode: u.regionCode, status: u.status, petsCount: u._count.pets, devicesCount: u._count.devices, onboardingCompleted: !!u.onboardingCompletedAt, createdAt: u.createdAt, lastActiveAt: u.lastActiveAt })),
    };
  }

  @Get('users/:id')
  @Roles('manager', 'support', 'analyst')
  @Perm('users.read') // v0.2.0 ДОБАВЛЕНО
  async user(@Param('id', UUID) id: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      include: {
        settings: true,
        pets: { where: { deletedAt: null }, include: { breed: { select: { nameRu: true } } } },
        devices: { include: { pushTokens: { select: { provider: true, isValid: true, createdAt: true } } } },
        consents: { orderBy: { occurredAt: 'desc' } },
        sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { issuedAt: 'desc' } },
        tickets: { orderBy: { createdAt: 'desc' } },
      },
    });
    const [notifications, audit] = await Promise.all([
      this.prisma.userNotification.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.auditLog.findMany({ where: { OR: [{ entityId: id }, { actorId: id }] }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return {
      id: u.id, emailMasked: u.emailMasked, displayName: u.displayName, hasFullName: !!u.lastNameEnc, birthYear: u.birthYear, sex: u.sex, regionCode: u.regionCode,
      avatarUrl: this.urls.signStable(u.avatarUrl), blockedAt: u.blockedAt, blockedReason: u.blockedReason, // v0.2.0 ДОБАВЛЕНО (3.2a)
      experienceLevel: u.experienceLevel, goals: u.goals, status: u.status, locale: u.locale, timezone: u.timezone, adminNote: u.adminNote,
      createdAt: u.createdAt, lastActiveAt: u.lastActiveAt, onboardingCompletedAt: u.onboardingCompletedAt, deletionScheduledAt: u.deletionScheduledAt,
      storageUsedBytes: Number(u.storageUsedBytes), settings: u.settings,
      pets: u.pets.map((p) => ({ id: p.id, name: p.name, breed: p.breed.nameRu, lifeStage: p.lifeStage, sizeClass: p.sizeClass, ageMonths: calc.ageMonths(p.birthDate), archivedAt: p.archivedAt })),
      devices: u.devices, consents: u.consents, tickets: u.tickets, notifications, audit,
      sessions: u.sessions.map((s) => ({ id: s.id, issuedAt: s.issuedAt, ip: s.ip, userAgent: s.userAgent })),
    };
  }

  /** Раскрытие ПДн с обязательной причиной (журналируется) */
  @Post('users/:id/unmask')
  @Roles('support', 'manager')
  @Perm('users.pii') // v0.2.0 ДОБАВЛЕНО
  async unmask(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { reason: string }, @ClientIp() ip: string) {
    if (!b.reason || b.reason.trim().length < 5) throw new BadRequestException({ code: 'pii.reason', message: 'Укажите причину раскрытия (не короче 5 символов)' });
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    await this.audit.admin(a, 'pii.unmask', 'user', id, undefined, b.reason, ip);
    return { email: this.crypto.decrypt(u.emailEnc), firstName: this.crypto.decrypt(u.firstNameEnc), lastName: this.crypto.decrypt(u.lastNameEnc), middleName: this.crypto.decrypt(u.middleNameEnc) };
  }

  /** Корректировка профиля пользователя менеджером */
  @Patch('users/:id')
  @Roles('manager', 'support')
  @Perm('users.edit') // v0.2.0 ДОБАВЛЕНО
  async updateUser(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: any, @ClientIp() ip: string) {
    const data: Prisma.UserUpdateInput = {};
    const plain = ['displayName', 'birthYear', 'regionCode', 'experienceLevel', 'goals', 'locale', 'timezone', 'adminNote', 'sex'] as const;
    plain.forEach((k) => k in b && ((data as any)[k] = b[k] === '' ? null : b[k]));
    if ('status' in b) {
      if (!['active', 'blocked'].includes(b.status)) throw new BadRequestException({ code: 'user.status', message: 'Допустимые статусы: active, blocked' });
      data.status = b.status;
    }
    if ('firstName' in b) data.firstNameEnc = this.crypto.encrypt(b.firstName);
    if ('lastName' in b) data.lastNameEnc = this.crypto.encrypt(b.lastName);
    if ('middleName' in b) data.middleNameEnc = this.crypto.encrypt(b.middleName);
    await this.prisma.user.update({ where: { id }, data });
    if (b.status === 'blocked') await this.prisma.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'blocked_by_admin' } });
    // В аудит пишем только названия изменённых полей, без значений ПДн
    await this.audit.admin(a, 'user.update', 'user', id, { fields: Object.keys(b) }, b.reason, ip);
    if (b.goals || b.experienceLevel) for (const p of await this.prisma.pet.findMany({ where: { ownerUserId: id, deletedAt: null } })) await this.pets.rebuildTrainingPlan(p.id);
    return this.user(id);
  }

  @Post('users/:id/sessions/revoke-all')
  @Roles('support', 'manager')
  @Perm('users.edit') // v0.2.0 ДОБАВЛЕНО
  async revokeAll(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string) {
    await this.prisma.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'admin_revoked' } });
    await this.audit.admin(a, 'user.sessions_revoked', 'user', id);
    return { ok: true };
  }

  /** Персональное push-сообщение пользователю (например, ответ поддержки или тест доставки) */
  @Post('users/:id/push')
  @Roles('manager', 'support')
  @Perm('users.edit') // v0.2.0 ДОБАВЛЕНО
  async pushUser(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { title: string; body: string; deeplink?: string }) {
    if (!b.title || !b.body) throw new BadRequestException({ code: 'push.required', message: 'Заголовок и текст обязательны' });
    const n = await this.push.notifyUser(id, 'system', b.title, b.body, { deeplink: b.deeplink });
    await this.audit.admin(a, 'push.direct', 'user', id, { notificationId: n.id });
    return n;
  }

  // ------------------------------------------------------------------ питомцы

  @Get('pets')
  @Roles('manager', 'support', 'veterinarian', 'analyst')
  @Perm('pets.read') // v0.2.0 ДОБАВЛЕНО
  async petsList(@Query('q') q?: string, @Query('lifeStage') lifeStage?: string, @Query('breedId') breedId?: string, @Query('page') page = '1', @Query('pageSize') pageSize = '25') {
    const take = Math.min(Number(pageSize) || 25, 100);
    const where: Prisma.PetWhereInput = { deletedAt: null, ...(lifeStage ? { lifeStage } : {}), ...(breedId ? { breedId } : {}), ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.pet.findMany({ where, include: { breed: { select: { nameRu: true } }, owner: { select: { id: true, displayName: true, emailMasked: true } } }, orderBy: { createdAt: 'desc' }, skip: (Math.max(Number(page), 1) - 1) * take, take }),
      this.prisma.pet.count({ where }),
    ]);
    return { total, page: Number(page), pageSize: take, items: items.map((p) => ({ ...this.pets.view(p), owner: p.owner })) };
  }

  @Get('pets/:id')
  @Roles('manager', 'support', 'veterinarian', 'analyst')
  @Perm('pets.read') // v0.2.0 ДОБАВЛЕНО
  async pet(@Param('id', UUID) id: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id }, include: { breed: true, owner: { select: { id: true, displayName: true, emailMasked: true, experienceLevel: true, goals: true } }, members: true, stageHistory: { orderBy: { occurredAt: 'desc' } } } });
    const [weights, vaccinations, meds, training, nutrition] = await Promise.all([
      this.prisma.petWeightLog.findMany({ where: { petId: id }, orderBy: { measuredAt: 'desc' }, take: 50 }),
      this.prisma.petVaccination.findMany({ where: { petId: id }, orderBy: { plannedDate: 'asc' } }),
      this.prisma.medCourse.findMany({ where: { petId: id }, include: { medication: true } }),
      this.pets.training(id),
      this.prisma.nutritionPlan.findFirst({ where: { petId: id, isActive: true }, include: { foodProduct: true } }),
    ]);
    return { ...this.pets.view(pet), weights: weights.map((w) => ({ ...w, weightKg: Number(w.weightKg) })), vaccinations, meds, training, nutrition };
  }

  @Patch('pets/:id')
  @Roles('manager', 'support', 'veterinarian')
  @Perm('pets.edit') // v0.2.0 ДОБАВЛЕНО
  async updatePet(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    const r = await this.pets.update(id, b);
    await this.audit.admin(a, 'pet.update', 'pet', id, b);
    return r;
  }

  @Patch('pets/:id/vaccinations/:vid')
  @Roles('veterinarian', 'manager')
  @Perm('pets.edit') // v0.2.0 ДОБАВЛЕНО
  async updVacc(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('vid', UUID) vid: string, @Body() b: any) {
    const v = await this.prisma.petVaccination.update({
      where: { id: vid },
      data: { title: b.title, status: b.status, plannedDate: b.plannedDate ? new Date(b.plannedDate) : undefined, performedDate: b.performedDate ? new Date(b.performedDate) : undefined, note: b.note },
    });
    await this.audit.admin(a, 'pet.vaccination_update', 'pet', id, b);
    return v;
  }

  // ------------------------------------------------------------------ дрессировка (корректировка плана)

  @Post('pets/:id/training/rebuild')
  @Roles('manager', 'content')
  @Perm('training.edit') // v0.2.0 ДОБАВЛЕНО
  async rebuild(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string) {
    await this.pets.rebuildTrainingPlan(id);
    await this.audit.admin(a, 'training.rebuild', 'pet', id);
    return this.pets.training(id);
  }

  /** Добавить навык в план (например, по запросу владельца или рекомендации кинолога) */
  @Post('pets/:id/training/items')
  @Roles('manager', 'content')
  @Perm('training.edit') // v0.2.0 ДОБАВЛЕНО
  async addItem(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { skillId: string; weekNumber: number; targetReps?: number; adminNote?: string }) {
    const plan = await this.prisma.trainingPlan.findFirst({ where: { petId: id, status: 'active' }, orderBy: { createdAt: 'desc' } });
    if (!plan) throw new BadRequestException({ code: 'training.no_plan', message: 'У питомца нет активного плана — пересоберите план' });
    await this.prisma.trainingPlan.update({ where: { id: plan.id }, data: { generatedBy: 'admin' } });
    const item = await this.prisma.trainingPlanItem.create({ data: { planId: plan.id, skillId: b.skillId, weekNumber: b.weekNumber ?? 1, targetReps: b.targetReps ?? 10, adminNote: b.adminNote, orderIndex: 99 } });
    await this.audit.admin(a, 'training.item_add', 'pet', id, b);
    return item;
  }

  @Patch('pets/:id/training/items/:itemId')
  @Roles('manager', 'content')
  @Perm('training.edit') // v0.2.0 ДОБАВЛЕНО
  async updItem(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('itemId', UUID) itemId: string, @Body() b: { weekNumber?: number; targetReps?: number; adminNote?: string }) {
    const item = await this.prisma.trainingPlanItem.update({ where: { id: itemId }, data: { weekNumber: b.weekNumber, targetReps: b.targetReps, adminNote: b.adminNote } });
    await this.audit.admin(a, 'training.item_update', 'pet', id, b);
    return item;
  }

  @Delete('pets/:id/training/items/:itemId')
  @Roles('manager', 'content')
  @Perm('training.edit') // v0.2.0 ДОБАВЛЕНО
  async delItem(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('itemId', UUID) itemId: string) {
    await this.prisma.trainingPlanItem.delete({ where: { id: itemId } });
    await this.audit.admin(a, 'training.item_delete', 'pet', id, { itemId });
    return { ok: true };
  }

  /** Персональные рекомендации — отображаются пользователю в разделе «Дрессировка» приложения и кабинета */
  @Post('pets/:id/recommendations')
  @Roles('manager', 'content', 'veterinarian')
  @Perm('training.edit') // v0.2.0 ДОБАВЛЕНО
  async addRec(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { title: string; body: string; notify?: boolean }) {
    if (!b.title || !b.body) throw new BadRequestException({ code: 'rec.required', message: 'Заголовок и текст обязательны' });
    const admin = await this.prisma.adminUser.findUnique({ where: { id: a.sub } });
    const rec = await this.prisma.trainingRecommendation.create({ data: { petId: id, title: b.title, body: b.body, authorAdminId: a.sub, authorName: admin?.fullName } });
    if (b.notify) {
      const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
      // v0.2.0 ИЗМЕНЕНО: у питомца может не быть владельца (приют) — тогда уведомлять некого, рекомендация сохраняется без push
      if (pet.ownerUserId) await this.push.notifyUser(pet.ownerUserId, 'training', 'Новая рекомендация по дрессировке', 'Кинолог добавил рекомендацию в план обучения', { deeplink: `hwp://training/${id}`, channelId: 'training' });
    }
    await this.audit.admin(a, 'training.recommendation_add', 'pet', id, { title: b.title });
    return rec;
  }

  @Patch('pets/:id/recommendations/:rid')
  @Roles('manager', 'content', 'veterinarian')
  @Perm('training.edit') // v0.2.0 ДОБАВЛЕНО
  async updRec(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('rid', UUID) rid: string, @Body() b: { title?: string; body?: string; isActive?: boolean }) {
    const rec = await this.prisma.trainingRecommendation.update({ where: { id: rid }, data: { title: b.title, body: b.body, isActive: b.isActive } });
    await this.audit.admin(a, 'training.recommendation_update', 'pet', id, b);
    return rec;
  }
}
