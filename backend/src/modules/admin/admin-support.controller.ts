import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard, AdminPrincipal, CurrentAdmin, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../push/push.service';

const UUID = new ParseUUIDPipe();
const STATUSES = ['open', 'in_progress', 'closed'];
const REPLY_MAX = 5000;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4c-2): обращения пользователей в админке — ответ, правка ответа, смена статуса, история, фильтры.
 *  - GET  /api/v1/admin/support-tickets?status=&archived=only|hide — список (до 200); archived: only — только перенесённые пользователем в архив, hide — без них.
 *  - GET  /api/v1/admin/support-tickets/:id — обращение и история событий (SupportTicketEvent) с именами сотрудников.
 *  - POST /api/v1/admin/support-tickets/:id/reply { reply, status? } — ответить или изменить уже данный ответ. status по умолчанию closed (open | in_progress | closed).
 *    Пишет reply, repliedBy, repliedAt (время ПЕРВОГО ответа не затирается при правке) и событие reply / reply_edited с текстом ответа (так сохраняются прежние редакции).
 *    Первый ответ отправляет пользователю push «Поддержка ответила…».
 *  - POST /api/v1/admin/support-tickets/:id/status { status } — сменить статус без ответа (событие status).
 * Доступ: роли support и manager (как у прежнего раздела). Прежние GET /admin/support и PATCH /admin/support/:id (admin-misc.controller.ts) не менялись и остаются для совместимости,
 * но PATCH не пишет события и repliedAt — админка теперь работает через маршруты этого файла.
 */
@ApiTags('admin-support')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Roles('support', 'manager')
@Controller('admin')
export class AdminSupportController {
  constructor(private prisma: PrismaService, private audit: AuditService, private push: PushService) {}

  private view(t: any) {
    return {
      id: t.id, subject: t.subject, message: t.message, status: t.status, reply: t.reply ?? null, repliedBy: t.repliedBy ?? null, repliedAt: t.repliedAt ?? null,
      editedAt: t.editedAt ?? null, createdAt: t.createdAt, archived: !!t.archivedByUserAt, user: t.user ?? null,
    };
  }

  private async find(id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { user: { select: { id: true, displayName: true, emailMasked: true } } } });
    if (!t) throw new NotFoundException({ code: 'support.not_found', message: 'Обращение не найдено' });
    return t;
  }

  @Get('support-tickets')
  async list(@Query('status') status?: string, @Query('archived') archived?: string) {
    const where: any = {};
    if (status) {
      if (!STATUSES.includes(status)) throw new BadRequestException({ code: 'support.status', message: `Статус: ${STATUSES.join(', ')}` });
      where.status = status;
    }
    if (archived === 'only') where.archivedByUserAt = { not: null };
    if (archived === 'hide') where.archivedByUserAt = null;
    const rows = await this.prisma.supportTicket.findMany({ where, include: { user: { select: { id: true, displayName: true, emailMasked: true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((t) => this.view(t));
  }

  @Get('support-tickets/:id')
  async detail(@Param('id', UUID) id: string) {
    const t = await this.find(id);
    const events = await this.prisma.supportTicketEvent.findMany({ where: { ticketId: id }, orderBy: { createdAt: 'asc' } });
    return {
      ...this.view(t),
      events: events.map((e) => ({ id: e.id, actor: e.actorType, actorName: e.actorType === 'admin' ? e.actorName : null, action: e.action, fromStatus: e.fromStatus, toStatus: e.toStatus, text: e.text, createdAt: e.createdAt })),
    };
  }

  @Post('support-tickets/:id/reply')
  async reply(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { reply?: string; status?: string }) {
    const t = await this.find(id);
    const reply = String(b?.reply ?? '').trim();
    if (!reply) throw new BadRequestException({ code: 'support.reply_required', message: 'Введите текст ответа' });
    if (reply.length > REPLY_MAX) throw new BadRequestException({ code: 'support.reply_long', message: `Ответ: не более ${REPLY_MAX} символов` });
    const status = b?.status ?? 'closed';
    if (!STATUSES.includes(status)) throw new BadRequestException({ code: 'support.status', message: `Статус: ${STATUS_LIST()}` });
    const first = !t.reply;
    const upd = await this.prisma.supportTicket.update({
      where: { id },
      data: { reply, status, repliedBy: a.email, repliedAt: first ? new Date() : t.repliedAt ?? new Date() },
      include: { user: { select: { id: true, displayName: true, emailMasked: true } } },
    });
    const changed = t.status !== status;
    await this.prisma.supportTicketEvent.create({
      data: { ticketId: id, actorType: 'admin', actorId: a.sub, actorName: a.email, action: first ? 'reply' : 'reply_edited', fromStatus: changed ? t.status : null, toStatus: changed ? status : null, text: reply },
    });
    if (first) {
      try {
        await this.push.notifyUser(t.userId, 'system', 'Ответ поддержки', 'Поддержка ответила на ваше обращение', { deeplink: 'hwp://settings/support' });
      } catch {
        // сбой push не должен отменять сохранённый ответ
      }
    }
    await this.audit.admin(a, first ? 'support.reply' : 'support.reply_edit', 'support_ticket', id);
    return this.view(upd);
  }

  @Post('support-tickets/:id/status')
  async setStatus(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { status?: string }) {
    const t = await this.find(id);
    const status = String(b?.status ?? '');
    if (!STATUSES.includes(status)) throw new BadRequestException({ code: 'support.status', message: `Статус: ${STATUS_LIST()}` });
    if (t.status === status) return this.view(t);
    const upd = await this.prisma.supportTicket.update({ where: { id }, data: { status }, include: { user: { select: { id: true, displayName: true, emailMasked: true } } } });
    await this.prisma.supportTicketEvent.create({ data: { ticketId: id, actorType: 'admin', actorId: a.sub, actorName: a.email, action: 'status', fromStatus: t.status, toStatus: status } });
    await this.audit.admin(a, 'support.status', 'support_ticket', id, { from: t.status, to: status });
    return this.view(upd);
  }
}

function STATUS_LIST(): string {
  return STATUSES.join(', ');
}
