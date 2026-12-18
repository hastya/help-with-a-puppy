import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { LegalDocumentVersion, Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin, Perm, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { isLegalType } from '../legal/legal.service';
import { SignedUrlService } from '../storage/signed-url.service';
import { StorageService } from '../storage/storage.service';

const UUID = new ParseUUIDPipe();
const PDF_MAX = 20 * 1024 * 1024;
const LABEL_RE = /^[0-9]{1,3}(\.[0-9]{1,3}){0,2}$/;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА: раздел админки «Соглашения» — PDF документов с версионностью.
 *  - GET    /admin/legal                       — документы и история версий (previewUrl — подписанная ссылка на 10 минут).
 *  - POST   /admin/legal/:type/versions        — multipart: file (PDF ≤ 20 МБ, сигнатура %PDF-), versionLabel (напр. 1.1 или 2.0), changeNote. Создаёт ЧЕРНОВИК.
 *  - PATCH  /admin/legal/versions/:id          — правка примечания (changeNote) только у черновика.
 *  - POST   /admin/legal/versions/:id/publish  — публикация: предыдущая опубликованная версия → archived (в одной транзакции). После публикации
 *                                                 все пользователи должны подтвердить новую версию (GET /me/consents/required).
 *  - DELETE /admin/legal/versions/:id          — удалить ТОЛЬКО черновик (опубликованные и архивные хранятся вечно — на них ссылаются согласия).
 * Права: запись — роль manager или право legal.edit; чтение — ещё support/analyst или legal.read. superadmin может всё.
 * Файлы лежат в каталоге legal/<type>/ хранилища (очистка users/ и pets/ его не трогает) — каталог входит в резервное копирование.
 */
@ApiTags('admin-legal')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin/legal')
export class AdminLegalController {
  constructor(private prisma: PrismaService, private audit: AuditService, private storage: StorageService, private urls: SignedUrlService) {}

  private view(v: LegalDocumentVersion) {
    return {
      id: v.id, versionLabel: v.versionLabel, status: v.status, fileName: v.fileName, sizeBytes: v.sizeBytes, sha256: v.sha256, changeNote: v.changeNote,
      createdByEmail: v.createdByEmail, publishedByEmail: v.publishedByEmail, publishedAt: v.publishedAt, archivedAt: v.archivedAt, createdAt: v.createdAt,
      previewUrl: v.fileKey ? this.urls.sign(v.fileKey, 600) : null,
    };
  }

  @Get()
  @Roles('manager', 'support', 'analyst')
  @Perm('legal.read', 'legal.edit')
  async list() {
    const docs = await this.prisma.legalDocument.findMany({ orderBy: { type: 'asc' }, include: { versions: { orderBy: { createdAt: 'desc' } } } });
    return { items: docs.map((d) => ({ id: d.id, type: d.type, titleRu: d.titleRu, versions: d.versions.map((v) => this.view(v)) })) };
  }

  @Post(':type/versions')
  @Roles('manager')
  @Perm('legal.edit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PDF_MAX } }))
  async upload(@CurrentAdmin() a: AdminPrincipal, @Param('type') type: string, @UploadedFile() file: Express.Multer.File, @Body() b: { versionLabel?: string; changeNote?: string }, @ClientIp() ip: string) {
    if (!isLegalType(type)) throw new NotFoundException({ code: 'legal.not_found', message: 'Документ не найден (terms или privacy)' });
    if (!file) throw new BadRequestException({ code: 'file.required', message: 'Файл не передан (поле «file»)' });
    if (file.mimetype !== 'application/pdf' || file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException({ code: 'legal.not_pdf', message: 'Допустим только PDF до 20 МБ' });
    const label = (b.versionLabel ?? '').trim();
    if (!LABEL_RE.test(label)) throw new BadRequestException({ code: 'legal.version_label', message: 'Номер версии: цифры через точку, например 1.1 или 2.0' });
    const note = b.changeNote?.trim() ? b.changeNote.trim().slice(0, 1000) : null;
    const doc = await this.prisma.legalDocument.findUniqueOrThrow({ where: { type } });
    const dup = await this.prisma.legalDocumentVersion.findUnique({ where: { documentId_versionLabel: { documentId: doc.id, versionLabel: label } } });
    if (dup) throw new BadRequestException({ code: 'legal.version_exists', message: `Версия ${label} уже есть — укажите другой номер` });
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const key = await this.storage.put(`legal/${type}`, 'document.pdf', file.buffer);
    const fileName = (file.originalname || `${type}-${label}.pdf`).slice(0, 200);
    const row = await this.prisma.legalDocumentVersion.create({
      data: { documentId: doc.id, versionLabel: label, status: 'draft', fileKey: key, fileName, sizeBytes: file.size, sha256, changeNote: note, createdByEmail: a.email },
    });
    await this.audit.admin(a, 'legal.version_upload', 'legal_version', row.id, { type, versionLabel: label, sizeBytes: file.size, sha256 }, undefined, ip);
    return this.view(row);
  }

  @Patch('versions/:id')
  @Roles('manager')
  @Perm('legal.edit')
  async edit(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { changeNote?: string | null }, @ClientIp() ip: string) {
    const v = await this.prisma.legalDocumentVersion.findUnique({ where: { id } });
    if (!v) throw new NotFoundException({ code: 'legal.version_not_found', message: 'Версия не найдена' });
    if (v.status !== 'draft') throw new BadRequestException({ code: 'legal.not_draft', message: 'Опубликованную версию редактировать нельзя' });
    const note = b.changeNote?.trim() ? b.changeNote.trim().slice(0, 1000) : null;
    const row = await this.prisma.legalDocumentVersion.update({ where: { id }, data: { changeNote: note } });
    await this.audit.admin(a, 'legal.version_edit', 'legal_version', id, { fields: ['changeNote'] }, undefined, ip);
    return this.view(row);
  }

  @Post('versions/:id/publish')
  @Roles('manager')
  @Perm('legal.edit')
  async publish(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const v = await this.prisma.legalDocumentVersion.findUnique({ where: { id }, include: { document: true } });
    if (!v) throw new NotFoundException({ code: 'legal.version_not_found', message: 'Версия не найдена' });
    if (v.status !== 'draft') throw new BadRequestException({ code: 'legal.not_draft', message: 'Опубликовать можно только черновик' });
    if (!v.fileKey) throw new BadRequestException({ code: 'legal.no_file', message: 'У версии нет PDF' });
    const prev = await this.prisma.legalDocumentVersion.findFirst({ where: { documentId: v.documentId, status: 'published' } });
    const now = new Date();
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (prev) ops.push(this.prisma.legalDocumentVersion.update({ where: { id: prev.id }, data: { status: 'archived', archivedAt: now } }));
    ops.push(this.prisma.legalDocumentVersion.update({ where: { id }, data: { status: 'published', publishedAt: now, publishedByEmail: a.email } }));
    await this.prisma.$transaction(ops);
    await this.audit.admin(a, 'legal.publish', 'legal_version', id, { type: v.document.type, from: prev?.versionLabel ?? null, to: v.versionLabel }, undefined, ip);
    return this.view(await this.prisma.legalDocumentVersion.findUniqueOrThrow({ where: { id } }));
  }

  @Delete('versions/:id')
  @Roles('manager')
  @Perm('legal.edit')
  async remove(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const v = await this.prisma.legalDocumentVersion.findUnique({ where: { id }, include: { document: true } });
    if (!v) throw new NotFoundException({ code: 'legal.version_not_found', message: 'Версия не найдена' });
    if (v.status !== 'draft') throw new BadRequestException({ code: 'legal.not_draft', message: 'Удалить можно только черновик' });
    await this.prisma.legalDocumentVersion.delete({ where: { id } });
    if (v.fileKey) await this.storage.remove(v.fileKey).catch(() => undefined);
    await this.audit.admin(a, 'legal.version_delete', 'legal_version', id, { type: v.document.type, versionLabel: v.versionLabel }, undefined, ip);
    return { ok: true };
  }
}
