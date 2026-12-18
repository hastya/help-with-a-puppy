import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuditService } from '../../common/audit.service';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PrismaService } from '../../prisma/prisma.service';

const UUID = new ParseUUIDPipe();
const SUBJECT_MAX = 200;
const MESSAGE_MAX = 5000;
const OPEN_MAX = 10;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4c-1): обращения в поддержку со стороны пользователя — правка, архив, история.
 *  - GET  /api/v1/me/support-tickets?archived=true|false — список (по умолчанию активные); поле archived, answered (есть ответ или закрыто), canEdit.
 *  - GET  /api/v1/me/support-tickets/:id — обращение и история событий (SupportTicketEvent): created, edited, archived, unarchived и события администратора, если они записаны.
 *  - POST /api/v1/me/support-tickets { subject, message } — создать (не более 10 незакрытых активных обращений; не чаще 5 раз за 10 минут).
 *  - PATCH /api/v1/me/support-tickets/:id { subject?, message? } — править можно, пока нет ответа и обращение не закрыто; прежний текст сохраняется в истории (событие edited).
 *  - POST /api/v1/me/support-tickets/:id/archive { archived?: boolean } — в архив (по умолчанию) или обратно; в архив переносятся только обращения с ответом или закрытые.
 * Старые GET/POST /api/v1/me/support (MeController) не менялись и работают для мобильного приложения: обращения, созданные ими, видны и здесь, но без события created.
 * В истории администратор показывается как «Поддержка» (имя и email сотрудника пользователю не отдаются).
 * ВАЖНО: админский PATCH /admin/support/:id (admin-misc.controller.ts) пока не записывает события и время ответа (repliedAt) — это этап 3.4c-2.
 */
@ApiTags('me-support')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('me')
export class MeSupportController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private view(t: any) {
    const answered = !!t.reply || t.status === 'closed';
    return {
      id: t.id, subject: t.subject, message: t.message, status: t.status, reply: t.reply ?? null, repliedAt: t.repliedAt ?? null, editedAt: t.editedAt ?? null,
      createdAt: t.createdAt, archived: !!t.archivedByUserAt, answered, canEdit: !answered,
    };
  }

  private async own(userId: string, id: string) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, userId } });
    if (!t) throw new NotFoundException({ code: 'support.not_found', message: 'Обращение не найдено' });
    return t;
  }

  private log(ticketId: string, userId: string, action: string, extra: { fromStatus?: string | null; toStatus?: string | null; text?: string | null } = {}) {
    return this.prisma.supportTicketEvent.create({ data: { ticketId, actorType: 'user', actorId: userId, action, ...extra } });
  }

  private clean(v: unknown, label: string, max: number): string {
    const s = String(v ?? '').trim();
    if (!s) throw new BadRequestException({ code: 'support.required', message: `${label}: заполните поле` });
    if (s.length > max) throw new BadRequestException({ code: 'support.too_long', message: `${label}: не более ${max} символов` });
    return s;
  }

  @Get('support-tickets')
  async list(@CurrentUser() u: UserPrincipal, @Query('archived') archived?: string) {
    const rows = await this.prisma.supportTicket.findMany({
      where: { userId: u.sub, archivedByUserAt: archived === 'true' ? { not: null } : null },
      orderBy: { createdAt: 'desc' }, take: 200,
    });
    return rows.map((t) => this.view(t));
  }

  @Get('support-tickets/:id')
  async detail(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    const t = await this.own(u.sub, id);
    const events = await this.prisma.supportTicketEvent.findMany({ where: { ticketId: id }, orderBy: { createdAt: 'asc' } });
    return {
      ...this.view(t),
      events: events.map((e) => ({ id: e.id, actor: e.actorType === 'user' ? 'user' : 'support', action: e.action, fromStatus: e.fromStatus, toStatus: e.toStatus, text: e.text, createdAt: e.createdAt })),
    };
  }

  @Post('support-tickets')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  async create(@CurrentUser() u: UserPrincipal, @Body() b: { subject?: string; message?: string }, @ClientIp() ip: string) {
    const subject = this.clean(b?.subject, 'Тема', SUBJECT_MAX);
    const message = this.clean(b?.message, 'Сообщение', MESSAGE_MAX);
    const open = await this.prisma.supportTicket.count({ where: { userId: u.sub, status: { not: 'closed' }, archivedByUserAt: null } });
    if (open >= OPEN_MAX) throw new BadRequestException({ code: 'support.limit', message: `Уже есть ${OPEN_MAX} незакрытых обращений. Дождитесь ответа или дополните существующее` });
    const t = await this.prisma.supportTicket.create({ data: { userId: u.sub, subject, message } });
    await this.log(t.id, u.sub, 'created', { toStatus: t.status });
    await this.audit.user(u.sub, 'support.create', 'support_ticket', t.id, ip);
    return this.view(t);
  }

  @Patch('support-tickets/:id')
  async edit(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { subject?: string; message?: string }, @ClientIp() ip: string) {
    const t = await this.own(u.sub, id);
    if (t.reply || t.status === 'closed') throw new BadRequestException({ code: 'support.locked', message: 'Обращение уже обработано — править его нельзя. Создайте новое обращение' });
    const data: { subject?: string; message?: string; editedAt: Date } = { editedAt: new Date() };
    if (b?.subject !== undefined) data.subject = this.clean(b.subject, 'Тема', SUBJECT_MAX);
    if (b?.message !== undefined) data.message = this.clean(b.message, 'Сообщение', MESSAGE_MAX);
    if (data.subject === undefined && data.message === undefined) throw new BadRequestException({ code: 'support.empty', message: 'Нечего менять' });
    const upd = await this.prisma.supportTicket.update({ where: { id }, data });
    await this.log(id, u.sub, 'edited', { text: `Было: «${t.subject}»\n${t.message}`.slice(0, 2000) });
    await this.audit.user(u.sub, 'support.edit', 'support_ticket', id, ip);
    return this.view(upd);
  }

  @Post('support-tickets/:id/archive')
  async archive(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { archived?: boolean }, @ClientIp() ip: string) {
    const t = await this.own(u.sub, id);
    const archived = b?.archived !== false;
    if (archived && !t.reply && t.status !== 'closed') throw new BadRequestException({ code: 'support.not_answered', message: 'В архив можно перенести только обращение с ответом или закрытое' });
    const upd = await this.prisma.supportTicket.update({ where: { id }, data: { archivedByUserAt: archived ? new Date() : null } });
    await this.log(id, u.sub, archived ? 'archived' : 'unarchived');
    await this.audit.user(u.sub, archived ? 'support.archive' : 'support.unarchive', 'support_ticket', id, ip);
    return this.view(upd);
  }
}
