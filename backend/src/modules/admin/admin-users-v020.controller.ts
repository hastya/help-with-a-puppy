import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin, Perm, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../prisma/prisma.service';

const UUID = new ParseUUIDPipe();
const PHONE_RE = /^\+?[0-9]{10,15}$/;
const VACC_STATUSES = ['planned', 'done', 'overdue', 'skipped'];
const MAX_PET_AGE_YEARS = 30; // v0.2.0: возраст собаки в планах не более 30 лет («собака не может жить 50 лет»)

function today(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}
function cleanPhone(v: unknown, label: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).replace(/[\s()\-]/g, '');
  if (!PHONE_RE.test(s)) throw new BadRequestException({ code: 'phone.invalid', message: `${label}: телефон в формате +79001234567 (10–15 цифр)` });
  return s;
}
function cleanText(v: unknown, label: string, max: number): string | null {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  if (s.length > max) throw new BadRequestException({ code: 'text.too_long', message: `${label}: не более ${max} символов` });
  return s || null;
}
function parseDate(v: unknown, label: string): Date | null {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new BadRequestException({ code: 'date.invalid', message: `${label}: некорректная дата` });
  return d;
}
function maskEmail(e: string): string {
  const [l, d] = e.split('@');
  return `${l.slice(0, 1)}***@${d}`;
}

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Новые возможности администратора по пользователям и питомцам (правки от 18.12.2026). Старый admin-users.controller.ts не менялся —
 * этот контроллер дополняет его (тот же префикс /admin, маршруты не пересекаются).
 *  - ДОБАВЛЕНО: полные ФИО/email/телефон/контакты (GET users/:id/full, каждый просмотр пишется в аудит pii.view).
 *  - ДОБАВЛЕНО: смена email и основного телефона, CRUD блока контактов (мессенджер, ник, телефон, почта, комментарий).
 *  - ДОБАВЛЕНО: блокировка/разблокировка (статус active ↔ blocked, завершает сессии), удаление пользователя с питомцами или без.
 *  - ДОБАВЛЕНО: привязка / перепривязка / отвязка питомца, список питомцев без владельца, полное удаление питомца из БД.
 *  - ДОБАВЛЕНО: добавление / полная правка / сброс статуса прививок, сброс данных по прививкам/питанию/тренировкам.
 * Доступ: по старым ролям (@Roles) ИЛИ по правам (@Perm) — см. AdminAuthGuard (логика «или» добавлена в этом же коммите).
 * ВНИМАНИЕ: файлы в хранилище (аватары, галерея, документы) при удалении пользователя/питомца пока не чистятся — очистка будет добавлена вместе с загрузкой файлов (следующая часть этапа 2).
 */
@ApiTags('admin-users-v020')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminUsersV020Controller {
  constructor(private prisma: PrismaService, private crypto: CryptoService, private audit: AuditService) {}

  // ------------------------------------------------------------------ пользователи

  /** Полные данные пользователя: ФИО, email, телефон, контакты. Каждое обращение пишется в аудит. */
  @Get('users/:id/full')
  @Roles('manager', 'support')
  @Perm('users.pii')
  async full(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id }, include: { contacts: { orderBy: { createdAt: 'asc' } } } });
    await this.audit.admin(a, 'pii.view', 'user', id, undefined, undefined, ip);
    return {
      id: u.id, status: u.status, blockedAt: u.blockedAt, blockedReason: u.blockedReason, avatarUrl: u.avatarUrl,
      email: this.crypto.decrypt(u.emailEnc), firstName: this.crypto.decrypt(u.firstNameEnc), lastName: this.crypto.decrypt(u.lastNameEnc), middleName: this.crypto.decrypt(u.middleNameEnc),
      phoneMain: this.crypto.decrypt(u.phoneMainEnc),
      contacts: u.contacts.map((c) => ({ id: c.id, messenger: c.messenger, nick: c.nick, phone: this.crypto.decrypt(c.phoneEnc), email: this.crypto.decrypt(c.emailEnc), comment: c.comment })),
    };
  }

  /** Смена email администратором. Требуется причина (аудит). Email должен быть уникальным. */
  @Patch('users/:id/email')
  @Roles('manager')
  @Perm('users.edit')
  async changeEmail(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { email: string; reason: string }, @ClientIp() ip: string) {
    const email = CryptoService.normalizeEmail(String(b.email ?? ''));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw new BadRequestException({ code: 'email.invalid', message: 'Некорректный email' });
    if (!b.reason || b.reason.trim().length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину (не короче 5 символов)' });
    const hash = this.crypto.hmac(email);
    const exists = await this.prisma.user.findUnique({ where: { emailHash: hash } });
    if (exists && exists.id !== id) throw new BadRequestException({ code: 'email.taken', message: 'Пользователь с таким email уже есть' });
    await this.prisma.user.update({ where: { id }, data: { emailEnc: this.crypto.encrypt(email), emailHash: hash, emailMasked: maskEmail(email) } });
    await this.audit.admin(a, 'user.email_change', 'user', id, { newEmailMasked: maskEmail(email) }, b.reason, ip);
    return { ok: true, emailMasked: maskEmail(email) };
  }

  /** Основной телефон (хранится зашифрованным). Пустое значение — очистить. */
  @Patch('users/:id/phone')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async phone(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { phone?: string | null }) {
    const phone = cleanPhone(b.phone, 'Основной телефон');
    await this.prisma.user.update({ where: { id }, data: { phoneMainEnc: phone ? this.crypto.encrypt(phone) : null } });
    await this.audit.admin(a, 'user.phone_update', 'user', id, { fields: ['phoneMain'] });
    return { ok: true };
  }

  // ---- блок контактной информации (мессенджер, ник, телефон, почта, комментарий)

  private async contactData(b: any, partial: boolean) {
    const out: any = {};
    if (!partial || 'messenger' in b) {
      const m = cleanText(b.messenger, 'Мессенджер', 32);
      if (m && !(await this.prisma.dictionaryItem.findFirst({ where: { group: 'messenger', code: m, isActive: true } }))) throw new BadRequestException({ code: 'contact.messenger', message: 'Мессенджер должен быть из списка (раздел «Значения списков», messenger)' });
      out.messenger = m;
    }
    if (!partial || 'nick' in b) out.nick = cleanText(b.nick, 'Ник', 64);
    if (!partial || 'phone' in b) { const p = cleanPhone(b.phone, 'Телефон контакта'); out.phoneEnc = p ? this.crypto.encrypt(p) : null; }
    if (!partial || 'email' in b) {
      const e = cleanText(b.email, 'Email контакта', 254);
      if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new BadRequestException({ code: 'email.invalid', message: 'Email контакта указан некорректно' });
      out.emailEnc = e ? this.crypto.encrypt(e.toLowerCase()) : null;
    }
    if (!partial || 'comment' in b) out.comment = cleanText(b.comment, 'Комментарий', 500);
    return out;
  }

  @Post('users/:id/contacts')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async addContact(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if ((await this.prisma.userContact.count({ where: { userId: id } })) >= 20) throw new BadRequestException({ code: 'contact.limit', message: 'Не более 20 контактов на пользователя' });
    const row = await this.prisma.userContact.create({ data: { userId: id, ...(await this.contactData(b, false)) } });
    await this.audit.admin(a, 'user.contact_add', 'user', id, { contactId: row.id });
    return { id: row.id };
  }

  @Patch('users/:id/contacts/:cid')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async updContact(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('cid', UUID) cid: string, @Body() b: any) {
    const c = await this.prisma.userContact.findFirst({ where: { id: cid, userId: id } });
    if (!c) throw new NotFoundException({ code: 'contact.not_found', message: 'Контакт не найден' });
    await this.prisma.userContact.update({ where: { id: cid }, data: await this.contactData(b, true) });
    await this.audit.admin(a, 'user.contact_update', 'user', id, { contactId: cid, fields: Object.keys(b) });
    return { ok: true };
  }

  @Delete('users/:id/contacts/:cid')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async delContact(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('cid', UUID) cid: string) {
    const r = await this.prisma.userContact.deleteMany({ where: { id: cid, userId: id } });
    if (!r.count) throw new NotFoundException({ code: 'contact.not_found', message: 'Контакт не найден' });
    await this.audit.admin(a, 'user.contact_delete', 'user', id, { contactId: cid });
    return { ok: true };
  }

  // ---- блокировка и удаление

  /** Блокировка: статус Активен → Заблокирован. Все активные сессии пользователя завершаются. */
  @Post('users/:id/block')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async block(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { reason?: string }, @ClientIp() ip: string) {
    const reason = cleanText(b.reason, 'Причина', 500);
    if (!reason || reason.length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину блокировки (не короче 5 символов)' });
    await this.prisma.user.update({ where: { id }, data: { status: 'blocked', blockedAt: new Date(), blockedReason: reason } });
    await this.prisma.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'blocked_by_admin' } });
    await this.audit.admin(a, 'user.block', 'user', id, undefined, reason, ip);
    return { ok: true, status: 'blocked' };
  }

  @Post('users/:id/unblock')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async unblock(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    await this.prisma.user.update({ where: { id }, data: { status: 'active', blockedAt: null, blockedReason: null } });
    await this.audit.admin(a, 'user.unblock', 'user', id, undefined, undefined, ip);
    return { ok: true, status: 'active' };
  }

  /**
   * Удаление пользователя из БД (необратимо). body: { confirm: 'DELETE', withPets: boolean, reason }.
   * withPets=true — питомцы пользователя удаляются вместе с ним; false — питомцы остаются без владельца (видны только админу).
   */
  @Delete('users/:id')
  @Roles('manager')
  @Perm('users.delete')
  async remove(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { confirm?: string; withPets?: boolean; reason?: string }, @ClientIp() ip: string) {
    if (b.confirm !== 'DELETE') throw new BadRequestException({ code: 'confirm.required', message: 'Подтвердите удаление: confirm = "DELETE"' });
    const reason = cleanText(b.reason, 'Причина', 500);
    if (!reason || reason.length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину удаления (не короче 5 символов)' });
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    const petsCount = await this.prisma.pet.count({ where: { ownerUserId: id } });
    const withPets = b.withPets === true;
    await this.prisma.$transaction([
      withPets ? this.prisma.pet.deleteMany({ where: { ownerUserId: id } }) : this.prisma.pet.updateMany({ where: { ownerUserId: id }, data: { ownerChangedAt: new Date() } }),
      this.prisma.user.delete({ where: { id } }),
    ]);
    await this.audit.admin(a, 'user.delete', 'user', id, { emailMasked: u.emailMasked, withPets, petsCount }, reason, ip);
    return { ok: true, petsDeleted: withPets ? petsCount : 0, petsDetached: withPets ? 0 : petsCount };
  }

  // ------------------------------------------------------------------ питомцы

  /** Питомцы без владельца (видны только администратору; для собак из приютов) */
  @Get('pets-ownerless')
  @Roles('manager', 'support', 'veterinarian', 'analyst')
  @Perm('pets.read')
  async ownerless(@Query('q') q?: string, @Query('page') page = '1', @Query('pageSize') pageSize = '25') {
    const take = Math.min(Number(pageSize) || 25, 100);
    const where = { deletedAt: null, ownerUserId: null, ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.pet.findMany({ where, include: { breed: { select: { nameRu: true } } }, orderBy: { createdAt: 'desc' }, skip: (Math.max(Number(page), 1) - 1) * take, take }),
      this.prisma.pet.count({ where }),
    ]);
    return { total, page: Number(page), pageSize: take, items: items.map((p) => ({ id: p.id, name: p.name, breed: p.breed.nameRu, lifeStage: p.lifeStage, sizeClass: p.sizeClass, birthDate: p.birthDate, ownerChangedAt: p.ownerChangedAt })) };
  }

  /**
   * Привязка / перепривязка / отвязка питомца. body: { ownerUserId: uuid | null, reason? }.
   * null — у питомца нет владельца (виден только админу). PetMember с ролью owner пересобирается.
   */
  @Patch('pets/:id/owner')
  @Roles('manager', 'support')
  @Perm('pets.edit')
  async setOwner(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { ownerUserId: string | null; reason?: string }, @ClientIp() ip: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    const next = b.ownerUserId ?? null;
    if (next) {
      if (!/^[0-9a-f-]{36}$/i.test(next)) throw new BadRequestException({ code: 'owner.invalid', message: 'Некорректный id пользователя' });
      const user = await this.prisma.user.findFirst({ where: { id: next, deletedAt: null } });
      if (!user) throw new NotFoundException({ code: 'owner.not_found', message: 'Пользователь не найден' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.pet.update({ where: { id }, data: { ownerUserId: next, ownerChangedAt: new Date() } });
      await tx.petMember.deleteMany({ where: { petId: id, role: 'owner' } });
      if (next) await tx.petMember.upsert({ where: { petId_userId: { petId: id, userId: next } }, create: { petId: id, userId: next, role: 'owner', status: 'active' }, update: { role: 'owner', status: 'active' } });
    });
    await this.audit.admin(a, next ? (pet.ownerUserId ? 'pet.owner_rebind' : 'pet.owner_bind') : 'pet.owner_unbind', 'pet', id, { from: pet.ownerUserId, to: next }, b.reason, ip);
    return { ok: true, ownerUserId: next };
  }

  /** Полное удаление питомца из БД (со всей историей: вес, прививки, лекарства, питание, галерея). body: { confirm: 'DELETE', reason } */
  @Delete('pets/:id')
  @Roles('manager')
  @Perm('pets.delete')
  async removePet(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { confirm?: string; reason?: string }, @ClientIp() ip: string) {
    if (b.confirm !== 'DELETE') throw new BadRequestException({ code: 'confirm.required', message: 'Подтвердите удаление: confirm = "DELETE"' });
    const reason = cleanText(b.reason, 'Причина', 500);
    if (!reason || reason.length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину удаления (не короче 5 символов)' });
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    await this.prisma.pet.delete({ where: { id } });
    await this.audit.admin(a, 'pet.delete', 'pet', id, { name: pet.name, ownerUserId: pet.ownerUserId }, reason, ip);
    return { ok: true };
  }

  // ------------------------------------------------------------------ прививки

  /** Проверки данных прививки: факт — не в будущем и не раньше рождения; план — не раньше рождения и не позже 30 лет. */
  private async vaccData(b: any, birth: Date, partial: boolean) {
    const data: any = {};
    const maxPlan = new Date(birth);
    maxPlan.setUTCFullYear(maxPlan.getUTCFullYear() + MAX_PET_AGE_YEARS);
    for (const k of ['title', 'productName', 'batchNumber', 'clinicName', 'vetName', 'note', 'skipReason'] as const) if (k in b) data[k] = cleanText(b[k], k, k === 'note' || k === 'skipReason' ? 1000 : 200);
    if (!partial && !data.title) throw new BadRequestException({ code: 'vacc.title', message: 'Укажите название прививки' });
    if ('doseNumber' in b) {
      const n = b.doseNumber === null || b.doseNumber === '' ? null : Number(b.doseNumber);
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 20)) throw new BadRequestException({ code: 'vacc.dose', message: 'Номер дозы — целое от 1 до 20' });
      data.doseNumber = n;
    }
    if ('status' in b) {
      if (!VACC_STATUSES.includes(b.status)) throw new BadRequestException({ code: 'vacc.status', message: `Статус: ${VACC_STATUSES.join(', ')}` });
      data.status = b.status;
    }
    if ('vaccineTypeId' in b) {
      if (b.vaccineTypeId && !/^[0-9a-f-]{36}$/i.test(b.vaccineTypeId)) throw new BadRequestException({ code: 'vacc.type', message: 'Некорректный тип вакцины' });
      data.vaccineTypeId = b.vaccineTypeId || null;
    }
    for (const k of ['plannedDate', 'nextDueDate'] as const) {
      if (!(k in b)) continue;
      const d = parseDate(b[k], k);
      if (d && (d < birth || d > maxPlan)) throw new BadRequestException({ code: 'vacc.date', message: `Дата плана должна быть от даты рождения до ${MAX_PET_AGE_YEARS} лет питомца` });
      data[k] = d;
    }
    if ('performedDate' in b) {
      const d = parseDate(b.performedDate, 'Дата прививки');
      if (d && d > today()) throw new BadRequestException({ code: 'vacc.future', message: 'Дата фактической прививки не может быть в будущем' });
      if (d && d < birth) throw new BadRequestException({ code: 'vacc.before_birth', message: 'Прививка не может быть раньше даты рождения питомца' });
      data.performedDate = d;
    }
    if (data.status === 'done' && !data.performedDate) data.performedDate = today();
    return data;
  }

  @Post('pets/:id/vaccinations')
  @Roles('veterinarian', 'manager')
  @Perm('pets.edit')
  async addVacc(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    const data = await this.vaccData(b, pet.birthDate, false);
    const row = await this.prisma.petVaccination.create({ data: { petId: id, source: 'manual', status: 'planned', ...data } });
    await this.audit.admin(a, 'pet.vaccination_add', 'pet', id, { vaccinationId: row.id, title: row.title });
    return row;
  }

  /** Полная правка существующей прививки (старый PATCH pets/:id/vaccinations/:vid правит только часть полей и остаётся без изменений). */
  @Put('pets/:id/vaccinations/:vid')
  @Roles('veterinarian', 'manager')
  @Perm('pets.edit')
  async editVacc(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('vid', UUID) vid: string, @Body() b: any) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    const cur = await this.prisma.petVaccination.findFirst({ where: { id: vid, petId: id } });
    if (!cur) throw new NotFoundException({ code: 'vacc.not_found', message: 'Прививка не найдена' });
    const row = await this.prisma.petVaccination.update({ where: { id: vid }, data: await this.vaccData(b, pet.birthDate, true) });
    await this.audit.admin(a, 'pet.vaccination_edit', 'pet', id, { vaccinationId: vid, fields: Object.keys(b) });
    return row;
  }

  /** Сброс статуса одной прививки в «запланирована» (если отметили случайно) */
  @Post('pets/:id/vaccinations/:vid/reset-status')
  @Roles('veterinarian', 'manager')
  @Perm('pets.edit')
  async resetVacc(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('vid', UUID) vid: string) {
    const r = await this.prisma.petVaccination.updateMany({ where: { id: vid, petId: id }, data: { status: 'planned', performedDate: null, skipReason: null } });
    if (!r.count) throw new NotFoundException({ code: 'vacc.not_found', message: 'Прививка не найдена' });
    await this.audit.admin(a, 'pet.vaccination_reset_status', 'pet', id, { vaccinationId: vid });
    return { ok: true };
  }

  @Delete('pets/:id/vaccinations/:vid')
  @Roles('veterinarian', 'manager')
  @Perm('pets.edit')
  async delVacc(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('vid', UUID) vid: string) {
    const r = await this.prisma.petVaccination.deleteMany({ where: { id: vid, petId: id } });
    if (!r.count) throw new NotFoundException({ code: 'vacc.not_found', message: 'Прививка не найдена' });
    await this.audit.admin(a, 'pet.vaccination_delete', 'pet', id, { vaccinationId: vid });
    return { ok: true };
  }

  // ------------------------------------------------------------------ сброс данных питомца

  /**
   * Сброс данных питомца. body: { scope: 'vaccinations' | 'nutrition' | 'training', confirm: true, reason }.
   *  - vaccinations: все прививки → «запланирована», даты прививок очищаются.
   *  - nutrition: планы питания деактивируются, журнал кормлений очищается.
   *  - training: удаляются занятия (вместе с медиа) и прогресс по навыкам; план остаётся.
   */
  @Post('pets/:id/reset')
  @Roles('manager', 'veterinarian')
  @Perm('pets.edit')
  async reset(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { scope?: string; confirm?: boolean; reason?: string }, @ClientIp() ip: string) {
    if (b.confirm !== true) throw new BadRequestException({ code: 'confirm.required', message: 'Подтвердите сброс: confirm = true' });
    const reason = cleanText(b.reason, 'Причина', 500);
    if (!reason || reason.length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину (не короче 5 символов)' });
    await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    let affected = 0;
    switch (b.scope) {
      case 'vaccinations':
        affected = (await this.prisma.petVaccination.updateMany({ where: { petId: id }, data: { status: 'planned', performedDate: null, skipReason: null, remindedOffsets: [] } })).count;
        break;
      case 'nutrition':
        affected = (await this.prisma.nutritionPlan.updateMany({ where: { petId: id, isActive: true }, data: { isActive: false } })).count + (await this.prisma.feedingLog.deleteMany({ where: { petId: id } })).count;
        break;
      case 'training':
        affected = (await this.prisma.trainingSession.deleteMany({ where: { petId: id } })).count + (await this.prisma.petSkillProgress.deleteMany({ where: { petId: id } })).count;
        break;
      default:
        throw new BadRequestException({ code: 'reset.scope', message: 'scope: vaccinations | nutrition | training' });
    }
    await this.audit.admin(a, `pet.reset_${b.scope}`, 'pet', id, { affected }, reason, ip);
    return { ok: true, scope: b.scope, affected };
  }
}
