import { Controller, ForbiddenException, Get, NotFoundException, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { SignedUrlService } from './signed-url.service';
import { StorageService } from './storage.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * GET /api/v1/files?k=&e=&s= — отдача файла по подписанной ссылке (без заголовка Authorization). Проверяются подпись и срок.
 * sendFile даёт поддержку Range (перемотка видео) и ETag. Заголовок Cross-Origin-Resource-Policy: cross-origin нужен, потому что helmet
 * по умолчанию запрещает загрузку ресурса другим источником (админка/web на другом домене или порту).
 * Только local-драйвер; при переходе на S3 этот контроллер заменяется редиректом на presigned URL.
 */
@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(private urls: SignedUrlService, private storage: StorageService) {}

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
}
