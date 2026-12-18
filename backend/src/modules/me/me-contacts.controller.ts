import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuditService } from '../../common/audit.service';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../prisma/prisma.service';

const UUID = new ParseUUIDPipe();
const PHONE_RE = /^\+?[0-9]{10,15}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const CONTACTS_MAX = 20;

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

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4a): основной телефон и блок контактной информации самого пользователя (web и мобильное приложение).
 *  - GET /api/v1/me/contacts — { phoneMain, contacts[], messengers[] }: свои данные в расшифрованном виде; messengers — активные записи справочника «Значения списков» (group = messenger).
 *  - PATCH /api/v1/me/phone { phone } — основной телефон; пустое значение очищает.
 *  - POST /api/v1/me/contacts, PATCH|DELETE /api/v1/me/contacts/:cid — контакты (мессенджер, ник, телефон, почта, комментарий), не более 20. При создании нужно хотя бы одно из полей: ник, телефон, email, комментарий.
 * Проверки те же, что в админке (admin-users-v020.controller.ts): телефон +79001234567, мессенджер только из справочника. Телефоны и email хранятся зашифрованными (CryptoService).
 * В аудит пишется только факт изменения, без содержимого. Новый файл выбран вместо правки MeController (как и user-avatars.controller.ts); маршруты с MeController не пересекаются.
 */
@ApiTags('me-contacts')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('me')
export class MeContactsController {
  constructor(private prisma: PrismaService, private crypto: CryptoService, private audit: AuditService) {}

  private view(c: { id: string; messenger: string | null; nick: string | null; phoneEnc: string | null; emailEnc: string | null; comment: string | null }) {
    return { id: c.id, messenger: c.messenger, nick: c.nick, phone: this.crypto.decrypt(c.phoneEnc), email: this.crypto.decrypt(c.emailEnc), comment: c.comment };
  }

  private async contactData(b: any, partial: boolean) {
    const out: any = {};
    if (!partial || 'messenger' in b) {
      const m = cleanText(b.messenger, 'Мессенджер', 32);
      if (m && !(await this.prisma.dictionaryItem.findFirst({ where: { group: 'messenger', code: m, isActive: true } }))) throw new BadRequestException({ code: 'contact.messenger', message: 'Выберите мессенджер из списка' });
      out.messenger = m;
    }
    if (!partial || 'nick' in b) out.nick = cleanText(b.nick, 'Ник', 64);
    if (!partial || 'phone' in b) { const p = cleanPhone(b.phone, 'Телефон контакта'); out.phoneEnc = p ? this.crypto.encrypt(p) : null; }
    if (!partial || 'email' in b) {
      const e = cleanText(b.email, 'Email контакта', 254);
      if (e && !EMAIL_RE.test(e)) throw new BadRequestException({ code: 'email.invalid', message: 'Email контакта указан некорректно' });
      out.emailEnc = e ? this.crypto.encrypt(e.toLowerCase()) : null;
    }
    if (!partial || 'comment' in b) out.comment = cleanText(b.comment, 'Комментарий', 500);
    return out;
  }

  @Get('contacts')
  async get(@CurrentUser() u: UserPrincipal) {
    const [user, rows, messengers] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: u.sub }, select: { phoneMainEnc: true } }),
      this.prisma.userContact.findMany({ where: { userId: u.sub }, orderBy: { createdAt: 'asc' } }),
      this.prisma.dictionaryItem.findMany({ where: { group: 'messenger', isActive: true }, orderBy: [{ sortOrder: 'asc' }, { nameRu: 'asc' }], select: { code: true, nameRu: true } }),
    ]);
    return { phoneMain: this.crypto.decrypt(user.phoneMainEnc), contacts: rows.map((c) => this.view(c)), messengers };
  }

  @Patch('phone')
  async phone(@CurrentUser() u: UserPrincipal, @Body() b: { phone?: string | null }, @ClientIp() ip: string) {
    const phone = cleanPhone(b?.phone, 'Основной телефон');
    await this.prisma.user.update({ where: { id: u.sub }, data: { phoneMainEnc: phone ? this.crypto.encrypt(phone) : null } });
    await this.audit.user(u.sub, 'user.phone_update', 'user', u.sub, ip);
    return { ok: true, phoneMain: phone };
  }

  @Post('contacts')
  async add(@CurrentUser() u: UserPrincipal, @Body() b: any, @ClientIp() ip: string) {
    if ((await this.prisma.userContact.count({ where: { userId: u.sub } })) >= CONTACTS_MAX) throw new BadRequestException({ code: 'contact.limit', message: `Не более ${CONTACTS_MAX} контактов` });
    const data = await this.contactData(b ?? {}, false);
    if (!data.nick && !data.phoneEnc && !data.emailEnc && !data.comment) throw new BadRequestException({ code: 'contact.empty', message: 'Заполните хотя бы одно поле: ник, телефон, email или комментарий' });
    const row = await this.prisma.userContact.create({ data: { userId: u.sub, ...data } });
    await this.audit.user(u.sub, 'user.contact_add', 'user', u.sub, ip);
    return this.view(row);
  }

  @Patch('contacts/:cid')
  async update(@CurrentUser() u: UserPrincipal, @Param('cid', UUID) cid: string, @Body() b: any, @ClientIp() ip: string) {
    const cur = await this.prisma.userContact.findFirst({ where: { id: cid, userId: u.sub } });
    if (!cur) throw new NotFoundException({ code: 'contact.not_found', message: 'Контакт не найден' });
    const row = await this.prisma.userContact.update({ where: { id: cid }, data: await this.contactData(b ?? {}, true) });
    await this.audit.user(u.sub, 'user.contact_update', 'user', u.sub, ip);
    return this.view(row);
  }

  @Delete('contacts/:cid')
  async remove(@CurrentUser() u: UserPrincipal, @Param('cid', UUID) cid: string, @ClientIp() ip: string) {
    const r = await this.prisma.userContact.deleteMany({ where: { id: cid, userId: u.sub } });
    if (!r.count) throw new NotFoundException({ code: 'contact.not_found', message: 'Контакт не найден' });
    await this.audit.user(u.sub, 'user.contact_delete', 'user', u.sub, ip);
    return { ok: true };
  }
}
