import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin, Perm, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ImageService } from '../storage/image.service';
import { SignedUrlService } from '../storage/signed-url.service';
import { StorageService } from '../storage/storage.service';

const UUID = new ParseUUIDPipe();
const MB = 1024 * 1024;
const AVATAR_MAX = 10 * MB;
const PHOTO_MAX = 15 * MB;
const VIDEO_MAX = 100 * MB;
const ICON_MAX = 2 * MB;
const GALLERY_MAX = 200;
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_MIME = ['video/mp4', 'video/webm', 'video/quicktime'];
const ICON_KINDS = { web: { field: 'faviconWebUrl', size: 64 }, app: { field: 'faviconAppUrl', size: 512 } } as const;

/** Видео определяем по сигнатуре: MP4/MOV — «ftyp» со смещения 4, WebM — EBML-заголовок 1A 45 DF A3 */
function sniffVideo(b: Buffer): 'mp4' | 'webm' | null {
  if (b.length > 12 && b.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return null;
}

function cleanCaption(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  if (s.length > 300) throw new BadRequestException({ code: 'media.caption', message: 'Подпись: не более 300 символов' });
  return s || null;
}

function parseTakenOn(v: unknown, birth: Date): Date | null {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new BadRequestException({ code: 'media.date', message: 'Дата: некорректный формат (ГГГГ-ММ-ДД)' });
  const endOfToday = new Date();
  endOfToday.setUTCHours(23, 59, 59, 999);
  if (d > endOfToday) throw new BadRequestException({ code: 'media.date_future', message: 'Дата съёмки не может быть в будущем' });
  if (d < birth) throw new BadRequestException({ code: 'media.date_before_birth', message: 'Дата съёмки не может быть раньше даты рождения питомца' });
  return d;
}

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Загрузка файлов из админки (multipart/form-data, поле «file»):
 *  - POST/DELETE /admin/users/:id/avatar  — аватар пользователя (JPEG/PNG/WebP ≤10 МБ → квадрат 512×512 WebP, автообрезка и сжатие на сервере).
 *  - POST/DELETE /admin/pets/:id/avatar   — аватар питомца (так же).
 *  - GET/POST /admin/pets/:id/media, PATCH/DELETE /admin/pets/:id/media/:mid — галерея питомца: фото (≤15 МБ, сжимается до 2048 px WebP)
 *    и видео (MP4/MOV/WebM ≤100 МБ, хранится как есть), подпись до 300 символов, дата съёмки (не в будущем и не раньше рождения). Галерея может быть
 *    пустой (актуально для приютов), лимит 200 файлов на питомца.
 * В БД хранится ключ файла; клиенту возвращается подписанная ссылка url (см. signed-url.service.ts), её срок ограничен — при истечении запросите список снова.
 * Ограничения текущей версии: длительность видео не проверяется (нет ffprobe) — только размер и формат; файлы принимаются в память (multer memoryStorage),
 * поэтому для крупных видео при нескольких одновременных загрузках нужен запас ОЗУ. Квота хранилища пользователя (User.storageUsedBytes) файлами админа не расходуется.
 *
 * [3.3d-1] ДОБАВЛЕНО: иконки организации (роль manager и право org.edit):
 *  - GET /admin/org/branding — состояние: для web и app — previewUrl (подписанная ссылка на 10 минут) и publicUrl (/api/v1/files/branding/<kind>, без подписи) либо null.
 *  - POST /admin/org/favicon/:kind (kind = web | app) — JPEG/PNG/WebP ≤2 МБ → PNG без обрезки (web 64×64, app 512×512, прозрачные поля).
 *    Файл лежит в каталоге branding/ (его не трогает очистка users/ и pets/), ключ пишется в OrgProfile.faviconWebUrl / faviconAppUrl, старый файл удаляется.
 *  - DELETE /admin/org/favicon/:kind — убрать иконку.
 *  Подключение фавикона в <head> сайта и иконки в приложение — отдельными шагами (нужен публичный маршрут с данными организации).
 */
@ApiTags('admin-files')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminFilesController {
  constructor(private prisma: PrismaService, private audit: AuditService, private storage: StorageService, private images: ImageService, private urls: SignedUrlService) {}

  private requireFile(f: Express.Multer.File | undefined): Express.Multer.File {
    if (!f) throw new BadRequestException({ code: 'file.required', message: 'Файл не передан (поле «file»)' });
    return f;
  }

  private async dropOld(key: string | null | undefined) {
    if (key) await this.storage.remove(key).catch(() => undefined);
  }

  // ------------------------------------------------------------------ аватары

  @Post('users/:id/avatar')
  @Roles('manager', 'support')
  @Perm('users.edit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX } }))
  async userAvatar(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @UploadedFile() file: Express.Multer.File, @ClientIp() ip: string) {
    const f = this.requireFile(file);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    const out = await this.images.avatar(f.buffer);
    const key = await this.storage.put(`users/${id}/avatar`, 'avatar.webp', out.data);
    await this.prisma.user.update({ where: { id }, data: { avatarUrl: key } });
    await this.dropOld(user.avatarUrl);
    await this.audit.admin(a, 'user.avatar_set', 'user', id, { sizeBytes: out.data.length }, undefined, ip);
    return { avatarUrl: key, url: this.urls.sign(key) };
  }

  @Delete('users/:id/avatar')
  @Roles('manager', 'support')
  @Perm('users.edit')
  async userAvatarDelete(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    await this.prisma.user.update({ where: { id }, data: { avatarUrl: null } });
    await this.dropOld(user.avatarUrl);
    await this.audit.admin(a, 'user.avatar_delete', 'user', id, undefined, undefined, ip);
    return { ok: true };
  }

  @Post('pets/:id/avatar')
  @Roles('manager', 'support', 'veterinarian')
  @Perm('pets.edit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX } }))
  async petAvatar(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @UploadedFile() file: Express.Multer.File, @ClientIp() ip: string) {
    const f = this.requireFile(file);
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    const out = await this.images.avatar(f.buffer);
    const key = await this.storage.put(`pets/${id}/avatar`, 'avatar.webp', out.data);
    await this.prisma.pet.update({ where: { id }, data: { avatarUrl: key } });
    await this.dropOld(pet.avatarUrl);
    await this.audit.admin(a, 'pet.avatar_set', 'pet', id, { sizeBytes: out.data.length }, undefined, ip);
    return { avatarUrl: key, url: this.urls.sign(key) };
  }

  @Delete('pets/:id/avatar')
  @Roles('manager', 'support', 'veterinarian')
  @Perm('pets.edit')
  async petAvatarDelete(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    await this.prisma.pet.update({ where: { id }, data: { avatarUrl: null } });
    await this.dropOld(pet.avatarUrl);
    await this.audit.admin(a, 'pet.avatar_delete', 'pet', id, undefined, undefined, ip);
    return { ok: true };
  }

  // ------------------------------------------------------------------ галерея питомца

  private mediaView(m: { id: string; kind: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number; durationSec: number | null; caption: string | null; takenOn: Date | null; createdAt: Date }) {
    return {
      id: m.id, kind: m.kind, fileName: m.fileName, mimeType: m.mimeType, sizeBytes: m.sizeBytes, durationSec: m.durationSec, caption: m.caption,
      takenOn: m.takenOn ? m.takenOn.toISOString().slice(0, 10) : null, createdAt: m.createdAt, url: this.urls.sign(m.fileKey, m.kind === 'video' ? 3600 : 600),
    };
  }

  @Get('pets/:id/media')
  @Roles('manager', 'support', 'veterinarian', 'analyst')
  @Perm('pets.read')
  async media(@Param('id', UUID) id: string) {
    await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    const rows = await this.prisma.petMedia.findMany({ where: { petId: id }, orderBy: [{ takenOn: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }] });
    return { total: rows.length, limit: GALLERY_MAX, items: rows.map((m) => this.mediaView(m)) };
  }

  @Post('pets/:id/media')
  @Roles('manager', 'support', 'veterinarian')
  @Perm('pets.edit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: VIDEO_MAX } }))
  async addMedia(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @UploadedFile() file: Express.Multer.File, @Body() b: { caption?: string; takenOn?: string }, @ClientIp() ip: string) {
    const f = this.requireFile(file);
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    if ((await this.prisma.petMedia.count({ where: { petId: id } })) >= GALLERY_MAX) throw new BadRequestException({ code: 'media.limit', message: `Лимит галереи — ${GALLERY_MAX} файлов на питомца` });
    const caption = cleanCaption(b.caption);
    const takenOn = parseTakenOn(b.takenOn, pet.birthDate);
    const baseName = (f.originalname || 'file').replace(/\.[^.]*$/, '').slice(0, 100) || 'file';

    let kind: 'photo' | 'video';
    let key: string;
    let mime: string;
    let size: number;
    let fileName: string;
    if (IMAGE_MIME.includes(f.mimetype)) {
      if (f.size > PHOTO_MAX) throw new BadRequestException({ code: 'media.photo_size', message: 'Фото: не более 15 МБ' });
      const out = await this.images.photo(f.buffer);
      kind = 'photo';
      mime = 'image/webp';
      size = out.data.length;
      fileName = `${baseName}.webp`;
      key = await this.storage.put(`pets/${id}/media`, fileName, out.data);
    } else if (VIDEO_MIME.includes(f.mimetype)) {
      const type = sniffVideo(f.buffer);
      if (!type) throw new BadRequestException({ code: 'media.video_invalid', message: 'Файл не похож на видео (допустимы MP4, MOV, WebM)' });
      kind = 'video';
      mime = type === 'webm' ? 'video/webm' : f.mimetype;
      size = f.size;
      fileName = f.originalname || `${baseName}.${type}`;
      key = await this.storage.put(`pets/${id}/media`, fileName, f.buffer);
    } else {
      throw new BadRequestException({ code: 'media.type', message: 'Допустимы фото JPEG/PNG/WebP и видео MP4/MOV/WebM' });
    }
    const row = await this.prisma.petMedia.create({ data: { petId: id, kind, fileKey: key, fileName, mimeType: mime, sizeBytes: size, caption, takenOn, uploadedByType: 'admin', uploadedById: a.sub } });
    await this.audit.admin(a, 'pet.media_add', 'pet', id, { mediaId: row.id, kind, sizeBytes: size }, undefined, ip);
    return this.mediaView(row);
  }

  @Patch('pets/:id/media/:mid')
  @Roles('manager', 'support', 'veterinarian')
  @Perm('pets.edit')
  async editMedia(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('mid', UUID) mid: string, @Body() b: { caption?: string | null; takenOn?: string | null }) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id } });
    const cur = await this.prisma.petMedia.findFirst({ where: { id: mid, petId: id } });
    if (!cur) throw new NotFoundException({ code: 'media.not_found', message: 'Файл галереи не найден' });
    const data: { caption?: string | null; takenOn?: Date | null } = {};
    if ('caption' in b) data.caption = cleanCaption(b.caption);
    if ('takenOn' in b) data.takenOn = parseTakenOn(b.takenOn, pet.birthDate);
    const row = await this.prisma.petMedia.update({ where: { id: mid }, data });
    await this.audit.admin(a, 'pet.media_edit', 'pet', id, { mediaId: mid, fields: Object.keys(b) });
    return this.mediaView(row);
  }

  @Delete('pets/:id/media/:mid')
  @Roles('manager', 'support', 'veterinarian')
  @Perm('pets.edit')
  async delMedia(@CurrentAdmin() a: AdminPrincipal, @Param('id', UUID) id: string, @Param('mid', UUID) mid: string) {
    const cur = await this.prisma.petMedia.findFirst({ where: { id: mid, petId: id } });
    if (!cur) throw new NotFoundException({ code: 'media.not_found', message: 'Файл галереи не найден' });
    await this.prisma.petMedia.delete({ where: { id: mid } });
    await this.dropOld(cur.fileKey);
    await this.audit.admin(a, 'pet.media_delete', 'pet', id, { mediaId: mid, kind: cur.kind });
    return { ok: true };
  }

  // ------------------------------------------------------------------ иконки организации (3.3d-1)

  private iconKind(kind: string) {
    const k = (ICON_KINDS as Record<string, { field: 'faviconWebUrl' | 'faviconAppUrl'; size: number }>)[kind];
    if (!k) throw new BadRequestException({ code: 'org.favicon_kind', message: 'Тип иконки: web или app' });
    return k;
  }

  private brandingView(org: { faviconWebUrl: string | null; faviconAppUrl: string | null } | null) {
    const one = (kind: 'web' | 'app', key: string | null | undefined) =>
      key && key.startsWith('branding/') ? { previewUrl: this.urls.sign(key, 600), publicUrl: `/api/v1/files/branding/${kind}` } : null;
    return { web: one('web', org?.faviconWebUrl), app: one('app', org?.faviconAppUrl) };
  }

  @Get('org/branding')
  @Roles('manager')
  @Perm('org.edit')
  async branding() {
    return this.brandingView(await this.prisma.orgProfile.findUnique({ where: { id: 'main' } }));
  }

  @Post('org/favicon/:kind')
  @Roles('manager')
  @Perm('org.edit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ICON_MAX } }))
  async setFavicon(@CurrentAdmin() a: AdminPrincipal, @Param('kind') kind: string, @UploadedFile() file: Express.Multer.File, @ClientIp() ip: string) {
    const k = this.iconKind(kind);
    const f = this.requireFile(file);
    if (!IMAGE_MIME.includes(f.mimetype)) throw new BadRequestException({ code: 'org.favicon_type', message: 'Допустимы JPEG, PNG и WebP до 2 МБ' });
    const out = await this.images.icon(f.buffer, k.size);
    const prev = await this.prisma.orgProfile.findUnique({ where: { id: 'main' } });
    const key = await this.storage.put(`branding/${kind}`, 'icon.png', out.data);
    const data = { [k.field]: key } as { faviconWebUrl?: string; faviconAppUrl?: string };
    const org = await this.prisma.orgProfile.upsert({ where: { id: 'main' }, create: { id: 'main', ...data }, update: data });
    const old = prev?.[k.field];
    if (old && old.startsWith('branding/')) await this.dropOld(old);
    await this.audit.admin(a, 'org.favicon_set', 'org', 'main', { kind, sizeBytes: out.data.length }, undefined, ip);
    return this.brandingView(org);
  }

  @Delete('org/favicon/:kind')
  @Roles('manager')
  @Perm('org.edit')
  async delFavicon(@CurrentAdmin() a: AdminPrincipal, @Param('kind') kind: string, @ClientIp() ip: string) {
    const k = this.iconKind(kind);
    const prev = await this.prisma.orgProfile.findUnique({ where: { id: 'main' } });
    const data = { [k.field]: null } as { faviconWebUrl?: null; faviconAppUrl?: null };
    const org = await this.prisma.orgProfile.upsert({ where: { id: 'main' }, create: { id: 'main', ...data }, update: data });
    const old = prev?.[k.field];
    if (old && old.startsWith('branding/')) await this.dropOld(old);
    await this.audit.admin(a, 'org.favicon_delete', 'org', 'main', { kind }, undefined, ip);
    return this.brandingView(org);
  }
}
