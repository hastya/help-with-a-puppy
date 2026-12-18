import { Controller, ForbiddenException, Get, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { SignedUrlService } from './signed-url.service';
import { StorageService } from './storage.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * GET /api/v1/files?k=&e=&s= — отдача файла по подписанной ссылке (без заголовка Authorization). Проверяются подпись и срок.
 * sendFile даёт поддержку Range (перемотка видео) и ETag. Заголовок Cross-Origin-Resource-Policy: cross-origin нужен, потому что helmet
 * по умолчанию запрещает загрузку ресурса другим источником (админка/web на другом домене или порту).
 * Только local-драйвер; при переходе на S3 этот контроллер заменяется редиректом на presigned URL.
 *
 * [3.3d-1] ДОБАВЛЕНО: GET /api/v1/files/branding/web|app — публичная отдача фавикона сайта и иконки приложения (без подписи и без авторизации,
 * кэш 1 час). Ключ файла берётся из OrgProfile (faviconWebUrl / faviconAppUrl); значение, не начинающееся с «branding/», игнорируется.
 * Для этого в конструктор добавлен PrismaService (если PrismaModule не глобальный — импортируйте его в модуль хранилища).
 */
@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(private urls: SignedUrlService, private storage: StorageService, private prisma: PrismaService) {}

  @Get()
  async file(@Query('k') k: string, @Query('e') e: string, @Query('s') s: string, @Res() res: Response) {
    if (!this.urls.verify(k, Number(e), s)) throw new ForbiddenException({ code: 'file.link_invalid', message: 'Ссылка недействительна или истекла — обновите страницу' });
    if (!(await this.storage.exists(k))) throw new NotFoundException({ code: 'file.not_found', message: 'Файл не найден' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(this.storage.absolutePath(k), { acceptRanges: true }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  }

  /** v0.2.0 ДОБАВЛЕНО (3.3d-1): публичный фавикон сайта (web) и иконка приложения (app) */
  @Get('branding/:kind')
  async branding(@Param('kind') kind: string, @Res() res: Response) {
    if (kind !== 'web' && kind !== 'app') throw new NotFoundException({ code: 'file.not_found', message: 'Файл не найден' });
    const org = await this.prisma.orgProfile.findUnique({ where: { id: 'main' } });
    const key = kind === 'web' ? org?.faviconWebUrl : org?.faviconAppUrl;
    if (!key || !key.startsWith('branding/') || !(await this.storage.exists(key))) throw new NotFoundException({ code: 'file.not_found', message: 'Файл не найден' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(this.storage.absolutePath(key), (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  }
}
