import { Body, Controller, Get, Headers, NotFoundException, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { isLegalType, LegalService } from './legal.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). Публичные маршруты соглашений (без авторизации):
 *  - GET /api/v1/legal/current            — актуальные версии terms и privacy (номер, есть ли PDF, ссылка fileUrl).
 *  - GET /api/v1/legal/:type/file[?v=1.1] — PDF документа (по умолчанию опубликованная версия; ?v= — опубликованная или архивная версия).
 * Маршруты пользователя (Bearer):
 *  - GET  /api/v1/me/consents/required — документы, которые нужно подтвердить снова (пустой список — всё подтверждено).
 *  - POST /api/v1/me/consents/accept   — {types:["terms","privacy"], source?:"web|android"}; возвращает оставшийся список required.
 * Важно: если в MeController уже есть маршрут с параметром вида me/consents/:x, его нужно объявить ПОСЛЕ этих контроллеров.
 */
@ApiTags('legal')
@Controller('legal')
export class LegalController {
  constructor(private legal: LegalService, private prisma: PrismaService, private storage: StorageService) {}

  @Get('current')
  async current() {
    return { items: await this.legal.publishedView() };
  }

  @Get(':type/file')
  async file(@Param('type') type: string, @Query('v') v: string | undefined, @Res() res: Response) {
    if (!isLegalType(type)) throw new NotFoundException({ code: 'legal.not_found', message: 'Документ не найден' });
    const row = await this.prisma.legalDocumentVersion.findFirst({
      where: v ? { document: { type }, versionLabel: v, status: { in: ['published', 'archived'] } } : { document: { type }, status: 'published' },
      select: { fileKey: true, fileName: true, versionLabel: true },
    });
    if (!row?.fileKey || !(await this.storage.exists(row.fileKey))) throw new NotFoundException({ code: 'legal.file_not_found', message: 'PDF документа не загружен' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${type}-${row.versionLabel}.pdf"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(this.storage.absolutePath(row.fileKey), (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  }
}

@ApiTags('legal')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('me/consents')
export class MeLegalController {
  constructor(private legal: LegalService) {}

  @Get('required')
  async required(@CurrentUser() u: UserPrincipal) {
    return { items: await this.legal.required(u.sub) };
  }

  @Post('accept')
  async accept(@CurrentUser() u: UserPrincipal, @Body() b: { types?: string[]; source?: string }, @ClientIp() ip: string, @Headers('user-agent') ua?: string) {
    const source = b.source === 'android' ? 'android' : 'web';
    const r = await this.legal.accept(u.sub, b.types, ip, ua, source);
    return { items: r.required };
  }
}
