import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { promises as fs } from 'fs';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { join } from 'path';
import { AuditService } from '../../common/audit.service';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PrismaService } from '../../prisma/prisma.service';
import { ImageService } from '../storage/image.service';
import { SignedUrlService } from '../storage/signed-url.service';
import { StorageService } from '../storage/storage.service';
import { PetsService } from './pets.service';

const UUID = new ParseUUIDPipe();
const MB = 1024 * 1024;
const PHOTO_MAX = 15 * MB;
const VIDEO_MAX = 100 * MB;
const GALLERY_MAX = 200;
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_MIME = ['video/mp4', 'video/webm', 'video/quicktime'];

/** Видео определяем по сигнатуре (как в admin-files.controller.ts): MP4/MOV — «ftyp» со смещения 4, WebM — EBML-заголовок */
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
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b-2): галерея питомца для пользователя (web и мобильное приложение). Та же таблица PetMedia, что и в админке
 * (admin-files.controller.ts): файлы, загруженные администратором, видны владельцу, и наоборот.
 *  - GET    /api/v1/pets/:id/media            — { total, limit, canEdit, items[] } (сначала по дате съёмки, без даты — в конце); ссылки url подписаны, живут около 2 часов.
 *  - POST   /api/v1/pets/:id/media            — multipart: file, caption?, takenOn? (ГГГГ-ММ-ДД). Фото JPEG/PNG/WebP ≤ 15 МБ → WebP ≤ 2048 px; видео MP4/MOV/WebM ≤ 100 МБ (как есть, длительность не проверяется).
 *  - PATCH  /api/v1/pets/:id/media/:mid       — { caption?, takenOn? }.
 *  - DELETE /api/v1/pets/:id/media/:mid.
 * Права: читать могут все с доступом к питомцу; менять — владелец и совладелец («помощник» caretaker — нет, как и в аватарах).
 * Лимит галереи — 200 файлов на питомца (общий с админкой). Файлы, загруженные ПОЛЬЗОВАТЕЛЕМ, расходуют квоту хранилища ВЛАДЕЛЬЦА питомца (User.storageUsedBytes)
 * и освобождают её при удалении; файлы администратора квоту не трогают. У питомца без владельца квота не учитывается.
 * Файлы при загрузке попадают во временный каталог os.tmpdir()/hwp-upload и удаляются после обработки (как в training.controller.ts).
 * ВАЖНО для сервера: nginx client_max_body_size ≥ 100m.
 */
@ApiTags('pet-media')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('pets')
export class PetMediaController {
  constructor(private prisma: PrismaService, private pets: PetsService, private images: ImageService, private storage: StorageService, private urls: SignedUrlService, private audit: AuditService) {}

  private view(m: { id: string; kind: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number; durationSec: number | null; caption: string | null; takenOn: Date | null; createdAt: Date; uploadedByType: string }) {
    return {
      id: m.id, kind: m.kind, fileName: m.fileName, mimeType: m.mimeType, sizeBytes: m.sizeBytes, durationSec: m.durationSec, caption: m.caption,
      takenOn: m.takenOn ? m.takenOn.toISOString().slice(0, 10) : null, createdAt: m.createdAt, byAdmin: m.uploadedByType === 'admin', url: this.urls.signStable(m.fileKey, 7200),
    };
  }

  private async editor(userId: string, petId: string) {
    const { pet, role } = await this.pets.assertAccess(userId, petId, true);
    if (role === 'caretaker') throw new ForbiddenException({ code: 'pet.role', message: 'Помощник не может менять галерею питомца' });
    return pet;
  }

  @Get(':id/media')
  async list(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    let canEdit = false;
    try {
      canEdit = (await this.pets.assertAccess(u.sub, id, true)).role !== 'caretaker';
    } catch {
      canEdit = false;
    }
    const rows = await this.prisma.petMedia.findMany({ where: { petId: id }, orderBy: [{ takenOn: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }] });
    return { total: rows.length, limit: GALLERY_MAX, canEdit, items: rows.map((m) => this.view(m)) };
  }

  @Post(':id/media')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: join(tmpdir(), 'hwp-upload') }), limits: { fileSize: VIDEO_MAX } }))
  async add(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @UploadedFile() file: Express.Multer.File, @Body() b: { caption?: string; takenOn?: string }, @ClientIp() ip: string) {
    if (!file) throw new BadRequestException({ code: 'file.required', message: 'Файл не передан (поле «file»)' });
    try {
      const pet = await this.editor(u.sub, id);
      if ((await this.prisma.petMedia.count({ where: { petId: id } })) >= GALLERY_MAX) throw new BadRequestException({ code: 'media.limit', message: `Лимит галереи — ${GALLERY_MAX} файлов на питомца` });
      const caption = cleanCaption(b?.caption);
      const takenOn = parseTakenOn(b?.takenOn, pet.birthDate);
      const baseName = (file.originalname || 'file').replace(/\.[^.]*$/, '').slice(0, 100) || 'file';
      const buf = await fs.readFile(file.path);

      let kind: 'photo' | 'video';
      let data: Buffer;
      let mime: string;
      let fileName: string;
      if (IMAGE_MIME.includes(file.mimetype)) {
        if (file.size > PHOTO_MAX) throw new BadRequestException({ code: 'media.photo_size', message: 'Фото: не более 15 МБ' });
        data = (await this.images.photo(buf)).data;
        kind = 'photo'; mime = 'image/webp'; fileName = `${baseName}.webp`;
      } else if (VIDEO_MIME.includes(file.mimetype)) {
        const type = sniffVideo(buf);
        if (!type) throw new BadRequestException({ code: 'media.video_invalid', message: 'Файл не похож на видео (допустимы MP4, MOV, WebM)' });
        data = buf;
        kind = 'video'; mime = type === 'webm' ? 'video/webm' : file.mimetype; fileName = file.originalname || `${baseName}.${type}`;
      } else {
        throw new BadRequestException({ code: 'media.type', message: 'Допустимы фото JPEG/PNG/WebP и видео MP4/MOV/WebM' });
      }
      const size = data.length;
      if (pet.ownerUserId) {
        const owner = await this.prisma.user.findUniqueOrThrow({ where: { id: pet.ownerUserId } });
        if (Number(owner.storageUsedBytes) + size > Number(owner.storageQuotaBytes)) throw new BadRequestException({ code: 'quota.storage', message: 'Недостаточно места в хранилище (2 ГБ на аккаунт)' });
      }
      const key = await this.storage.put(`pets/${id}/media`, fileName, data);
      let row;
      try {
        row = await this.prisma.petMedia.create({ data: { petId: id, kind, fileKey: key, fileName, mimeType: mime, sizeBytes: size, caption, takenOn, uploadedByType: 'user', uploadedById: u.sub } });
      } catch (e) {
        await this.storage.remove(key).catch(() => undefined);
        throw e;
      }
      if (pet.ownerUserId) await this.prisma.user.update({ where: { id: pet.ownerUserId }, data: { storageUsedBytes: { increment: size } } });
      await this.audit.user(u.sub, 'pet.media_add', 'pet', id, ip);
      return this.view(row);
    } finally {
      await fs.unlink(file.path).catch(() => undefined);
    }
  }

  @Patch(':id/media/:mid')
  async edit(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('mid', UUID) mid: string, @Body() b: { caption?: string | null; takenOn?: string | null }, @ClientIp() ip: string) {
    const pet = await this.editor(u.sub, id);
    const cur = await this.prisma.petMedia.findFirst({ where: { id: mid, petId: id } });
    if (!cur) throw new NotFoundException({ code: 'media.not_found', message: 'Файл галереи не найден' });
    const data: { caption?: string | null; takenOn?: Date | null } = {};
    if (b && 'caption' in b) data.caption = cleanCaption(b.caption);
    if (b && 'takenOn' in b) data.takenOn = parseTakenOn(b.takenOn, pet.birthDate);
    const row = await this.prisma.petMedia.update({ where: { id: mid }, data });
    await this.audit.user(u.sub, 'pet.media_edit', 'pet', id, ip);
    return this.view(row);
  }

  @Delete(':id/media/:mid')
  async remove(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('mid', UUID) mid: string, @ClientIp() ip: string) {
    const pet = await this.editor(u.sub, id);
    const cur = await this.prisma.petMedia.findFirst({ where: { id: mid, petId: id } });
    if (!cur) throw new NotFoundException({ code: 'media.not_found', message: 'Файл галереи не найден' });
    await this.prisma.petMedia.delete({ where: { id: mid } });
    await this.storage.remove(cur.fileKey).catch(() => undefined);
    if (cur.uploadedByType === 'user' && pet.ownerUserId) {
      await this.prisma.user.updateMany({ where: { id: pet.ownerUserId, storageUsedBytes: { gte: BigInt(cur.sizeBytes) } }, data: { storageUsedBytes: { decrement: BigInt(cur.sizeBytes) } } });
    }
    await this.audit.user(u.sub, 'pet.media_delete', 'pet', id, ip);
    return { ok: true };
  }
}
