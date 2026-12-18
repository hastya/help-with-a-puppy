import { BadGatewayException, BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin, Perm, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../prisma/prisma.service';

const UUID = new ParseUUIDPipe();
const PAGE = 20;
const VK_V = '5.199';
const OWNER_RE = /^-?\d{1,15}$/;
const USAGE = ['training', 'nutrition', 'health', 'other'];

interface RemoteVideo { externalId: string; title: string; description: string | null; url: string; embedUrl: string; durationSec: number | null; publishedAt: string | null }
interface Creds { o: string; t?: string }
type Account = { provider: string; status: string; accessTokenEnc: string | null };

function unreachable(): never {
  throw new BadGatewayException({ code: 'video.unreachable', message: 'Сервис видео не отвечает. Повторите позже' });
}

/** GET/POST с таймаутом 8 с; тип ответа any, чтобы не зависеть от DOM-типов fetch */
async function remoteJson(url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<any> {
  let res: any;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  } catch {
    unreachable();
  }
  if (res.status === 404) throw new BadRequestException({ code: 'video.not_found', message: 'Канал или владелец не найден — проверьте ID' });
  if (!res.ok) throw new BadGatewayException({ code: 'video.remote_error', message: `Сервис видео вернул ошибку ${res.status}` });
  try {
    return await res.json();
  } catch {
    throw new BadGatewayException({ code: 'video.remote_error', message: 'Сервис видео вернул непонятный ответ' });
  }
}

/** Метод VK API. Токен передаётся в теле POST-запроса, а не в адресе, чтобы не попадать в журналы */
async function vkCall(method: string, params: Record<string, string>, token: string): Promise<any> {
  const body = new URLSearchParams({ ...params, access_token: token, v: VK_V }).toString();
  const j = await remoteJson(`https://api.vk.com/method/${method}`, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  if (j?.error) throw new BadRequestException({ code: 'video.vk_error', message: `VK: ${String(j.error.error_msg ?? 'ошибка').slice(0, 200)}` });
  return j?.response;
}

const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.3d-2): подключение аккаунтов Rutube / VK и выбор видео из списка аккаунта.
 *  - POST /admin/video/accounts/:id/connect { ownerId?, token? } — подключить аккаунт (роль manager, право video.edit).
 *      VK: нужен токен доступа с правом «video»; ownerId — ID пользователя или сообщества со знаком «минус», пусто — ID владельца токена. Проверка: users.get и video.get.
 *      Rutube: нужен только числовой ID канала (токен не нужен: список видео канала публичный; токен Rutube выдаётся только через поддержку и нужен для скрытых видео и загрузки — здесь не используется).
 *  - POST /admin/video/accounts/:id/disconnect — стереть токен и ID, статус disconnected.
 *  - GET /admin/video/accounts/:id/videos?page=1 — страница видео аккаунта (20 шт.): externalId, название, описание, ссылка, адрес плеера, длительность, дата, imported (ссылка уже есть в «Видео»).
 *  - POST /admin/video/accounts/:id/import { page, ids[], usage?, isPublished? } — добавить выбранные видео в справочник VideoLink. Сервер заново запрашивает ту же страницу и берёт данные оттуда,
 *      а не от клиента (ссылки и адреса плеера строятся на сервере, только rutube.ru и vk.com). Дубли по ссылке пропускаются. По умолчанию видео НЕ публикуются (isPublished=false).
 * ХРАНЕНИЕ: ID владельца и токен лежат одним зашифрованным JSON {"o":ownerId,"t":token} в VideoAccount.accessTokenEnc (AES-256-GCM, CryptoService) — отдельного столбца и миграции не требуется.
 * Токен никогда не возвращается клиенту и не пишется в аудит. Запросы к внешним сервисам идут только на фиксированные адреса rutube.ru и api.vk.com (ID проверяется регулярным выражением).
 * Ограничения: нужен доступ сервера в интернет (на локальном ПК и на сервере); поля ответов Rutube (results, has_next, id, title, description, duration, publication_ts/created_ts) разобраны по публичной документации,
 * но с живым Rutube/VK не проверялись — при расхождении формата правьте fetchPage().
 */
@ApiTags('admin-video')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin/video')
export class AdminVideoController {
  constructor(private prisma: PrismaService, private audit: AuditService, private crypto: CryptoService) {}

  private creds(acc: Account): Creds | null {
    const raw = this.crypto.decrypt(acc.accessTokenEnc);
    if (!raw) return null;
    try {
      const c = JSON.parse(raw);
      return typeof c?.o === 'string' && OWNER_RE.test(c.o) ? { o: c.o, t: typeof c.t === 'string' ? c.t : undefined } : null;
    } catch {
      return null;
    }
  }

  private requireCreds(acc: Account): Creds {
    const c = acc.status === 'connected' ? this.creds(acc) : null;
    if (!c || (acc.provider === 'vk' && !c.t)) throw new BadRequestException({ code: 'video.not_connected', message: 'Аккаунт не подключён — подключите его заново' });
    return c;
  }

  private async fetchPage(provider: string, c: Creds, page: number): Promise<{ items: RemoteVideo[]; hasNext: boolean }> {
    if (provider === 'rutube') {
      const j = await remoteJson(`https://rutube.ru/api/video/person/${c.o}/?page=${page}&format=json`);
      const items = (Array.isArray(j?.results) ? j.results : [])
        .map((r: any): RemoteVideo => {
          const id = String(r?.id ?? '').toLowerCase();
          const dur = Number(r?.duration);
          return {
            externalId: id, title: str(r?.title, 200).trim() || 'Без названия', description: r?.description ? str(r.description, 2000) : null,
            url: `https://rutube.ru/video/${id}/`, embedUrl: `https://rutube.ru/play/embed/${id}`,
            durationSec: Number.isFinite(dur) && dur >= 0 ? Math.round(dur) : null, publishedAt: r?.publication_ts ?? r?.created_ts ?? null,
          };
        })
        .filter((v: RemoteVideo) => /^[0-9a-f]{32}$/.test(v.externalId));
      return { items, hasNext: !!j?.has_next };
    }
    const r = await vkCall('video.get', { owner_id: c.o, count: String(PAGE), offset: String((page - 1) * PAGE) }, c.t as string);
    const items = (Array.isArray(r?.items) ? r.items : [])
      .filter((v: any) => Number.isInteger(v?.id) && Number.isInteger(v?.owner_id))
      .map((v: any): RemoteVideo => ({
        externalId: `${v.owner_id}_${v.id}`, title: str(v.title, 200).trim() || 'Без названия', description: v.description ? str(v.description, 2000) : null,
        url: `https://vk.com/video${v.owner_id}_${v.id}`,
        embedUrl: typeof v.player === 'string' && /^https:\/\/vk\.com\//.test(v.player) ? v.player : `https://vk.com/video_ext.php?oid=${v.owner_id}&id=${v.id}`,
        durationSec: Number.isFinite(Number(v.duration)) ? Math.round(Number(v.duration)) : null, publishedAt: v.date ? new Date(Number(v.date) * 1000).toISOString() : null,
      }));
    return { items, hasNext: (page - 1) * PAGE + items.length < Number(r?.count ?? 0) };
  }

  @Post('accounts/:id/connect')
  @Roles('manager')
  @Perm('video.edit')
  async connect(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { ownerId?: string; token?: string }, @ClientIp() ip: string) {
    const acc = await this.prisma.videoAccount.findUniqueOrThrow({ where: { id } });
    let ownerId = String(b?.ownerId ?? '').trim();
    const token = String(b?.token ?? '').trim();
    if (ownerId && !OWNER_RE.test(ownerId)) throw new BadRequestException({ code: 'video.owner', message: 'ID — только цифры (для сообщества VK со знаком «минус»)' });
    let creds: Creds;
    if (acc.provider === 'vk') {
      if (token.length < 20 || token.length > 500 || /\s/.test(token)) throw new BadRequestException({ code: 'video.token', message: 'Укажите токен доступа VK (без пробелов)' });
      if (!ownerId) {
        const u = await vkCall('users.get', {}, token);
        const uid = Array.isArray(u) ? u[0]?.id : undefined;
        if (!Number.isInteger(uid)) throw new BadRequestException({ code: 'video.owner', message: 'Не удалось определить ID владельца токена — укажите ID вручную' });
        ownerId = String(uid);
      }
      await vkCall('video.get', { owner_id: ownerId, count: '1' }, token);
      creds = { o: ownerId, t: token };
    } else if (acc.provider === 'rutube') {
      if (!ownerId || ownerId.startsWith('-')) throw new BadRequestException({ code: 'video.owner', message: 'Укажите числовой ID канала Rutube' });
      await remoteJson(`https://rutube.ru/api/video/person/${ownerId}/?format=json`);
      creds = { o: ownerId };
    } else {
      throw new BadRequestException({ code: 'video.provider', message: 'Неизвестный ресурс' });
    }
    await this.prisma.videoAccount.update({ where: { id }, data: { accessTokenEnc: this.crypto.encrypt(JSON.stringify(creds)), status: 'connected' } });
    await this.audit.admin(a, 'video_account.connect', 'video_account', id, { provider: acc.provider, ownerId }, undefined, ip);
    return { ok: true, ownerId };
  }

  @Post('accounts/:id/disconnect')
  @Roles('manager')
  @Perm('video.edit')
  async disconnect(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const acc = await this.prisma.videoAccount.findUniqueOrThrow({ where: { id } });
    await this.prisma.videoAccount.update({ where: { id }, data: { accessTokenEnc: null, status: 'disconnected' } });
    await this.audit.admin(a, 'video_account.disconnect', 'video_account', id, { provider: acc.provider }, undefined, ip);
    return { ok: true };
  }

  @Get('accounts/:id/videos')
  @Roles('manager', 'content')
  @Perm('video.read')
  async videos(@Param('id', UUID) id: string, @Query('page') pageQ?: string) {
    const page = Math.min(Math.max(parseInt(pageQ ?? '1', 10) || 1, 1), 500);
    const acc = await this.prisma.videoAccount.findUniqueOrThrow({ where: { id } });
    const c = this.requireCreds(acc);
    const { items, hasNext } = await this.fetchPage(acc.provider, c, page);
    const have = new Set((await this.prisma.videoLink.findMany({ where: { url: { in: items.map((i) => i.url) } }, select: { url: true } })).map((x) => x.url));
    return { page, pageSize: PAGE, hasNext, ownerId: c.o, items: items.map((i) => ({ ...i, imported: have.has(i.url) })) };
  }

  @Post('accounts/:id/import')
  @Roles('manager', 'content')
  @Perm('video.edit')
  async importVideos(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Body() b: { page?: number; ids?: string[]; usage?: string; isPublished?: boolean }, @ClientIp() ip: string) {
    const ids = Array.isArray(b?.ids) ? [...new Set(b.ids.map(String))].slice(0, PAGE) : [];
    if (!ids.length) throw new BadRequestException({ code: 'video.ids', message: 'Выберите хотя бы одно видео' });
    if (b.usage && !USAGE.includes(b.usage)) throw new BadRequestException({ code: 'video.usage', message: 'Неизвестное значение «Где используется»' });
    const page = Math.min(Math.max(Number(b.page) || 1, 1), 500);
    const acc = await this.prisma.videoAccount.findUniqueOrThrow({ where: { id } });
    const c = this.requireCreds(acc);
    const { items } = await this.fetchPage(acc.provider, c, page);
    const chosen = items.filter((i) => ids.includes(i.externalId));
    if (chosen.length !== ids.length) throw new BadRequestException({ code: 'video.stale', message: 'Список видео изменился — обновите страницу и выберите заново' });
    const have = new Set((await this.prisma.videoLink.findMany({ where: { url: { in: chosen.map((i) => i.url) } }, select: { url: true } })).map((x) => x.url));
    let created = 0;
    let skipped = 0;
    for (const v of chosen) {
      if (have.has(v.url)) { skipped++; continue; }
      try {
        await this.prisma.videoLink.create({ data: { provider: acc.provider, url: v.url, externalId: v.externalId, embedUrl: v.embedUrl, title: v.title, description: v.description, usage: b.usage || null, accountId: id, isPublished: !!b.isPublished } });
        created++;
      } catch (e: any) {
        if (e?.code === 'P2002') skipped++; else throw e;
      }
    }
    await this.prisma.videoAccount.update({ where: { id }, data: { lastSyncAt: new Date() } });
    await this.audit.admin(a, 'video.import', 'video_account', id, { provider: acc.provider, created, skipped, published: !!b.isPublished }, undefined, ip);
    return { created, skipped };
  }
}
