import { BadRequestException, Controller, Delete, ForbiddenException, Param, ParseUUIDPipe, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuditService } from '../../common/audit.service';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PrismaService } from '../../prisma/prisma.service';
import { PetsService } from '../pets/pets.service';
import { ImageService } from '../storage/image.service';
import { SignedUrlService } from '../storage/signed-url.service';
import { StorageService } from '../storage/storage.service';

const UUID = new ParseUUIDPipe();
const AVATAR_MAX = 10 * 1024 * 1024;
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 2.8):
 * Загрузка аватаров самим пользователем (мобильное приложение и web), multipart/form-data, поле «file»:
 *  - POST/DELETE /api/v1/me/avatar         — аватар профиля.
 *  - POST/DELETE /api/v1/pets/:id/avatar   — аватар питомца (владелец и совладелец; «помощник» (caretaker) карточку менять не может, как и в PetsService.update).
 * Обработка та же, что в админке (admin-files.controller.ts): JPEG/PNG/WebP ≤10 МБ → квадрат 512×512 WebP, автообрезка и сжатие на сервере (ImageService).
 * Ответ: { avatarUrl } — подписанная ссылка (стабильная в течение часа), в БД хранится ключ файла. На клиенте HEIC нужно перед отправкой конвертировать в JPEG.
 * Ограничения: не более 10 загрузок в минуту (Throttle); аватар (около 30–80 КБ) квоту хранилища User.storageUsedBytes не расходует.
 * Новый отдельный контроллер выбран вместо правки PetsController/MeController, чтобы не менять большие файлы; маршруты не пересекаются с уже существующими.
 */
@ApiTags('avatars')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller()
export class UserAvatarsController {
  constructor(
    private prisma: PrismaService,
    private pets: PetsService,
    private images: ImageService,
    private storage: StorageService,
    private urls: SignedUrlService,
    private audit: AuditService,
  ) {}

  private checkFile(f: Express.Multer.File | undefined): Express.Multer.File {
    if (!f) throw new BadRequestException({ code: 'file.required', message: 'Файл не передан (поле «file»)' });
    if (!IMAGE_MIME.includes(f.mimetype)) throw new BadRequestException({ code: 'avatar.type', message: 'Допустимы форматы JPEG, PNG, WebP' });
    return f;
  }

  private async dropOld(key: string | null | undefined) {
    if (key) await this.storage.remove(key).catch(() => undefined);
  }

  // ------------------------------------------------------------------ аватар профиля

  @Post('me/avatar')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX } }))
  async setMyAvatar(@CurrentUser() u: UserPrincipal, @UploadedFile() file: Express.Multer.File, @ClientIp() ip: string) {
    const f = this.checkFile(file);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.sub } });
    const out = await this.images.avatar(f.buffer);
    const key = await this.storage.put(`users/${u.sub}/avatar`, 'avatar.webp', out.data);
    await this.prisma.user.update({ where: { id: u.sub }, data: { avatarUrl: key } });
    await this.dropOld(user.avatarUrl);
    await this.audit.user(u.sub, 'user.avatar_set', 'user', u.sub, ip);
    return { avatarUrl: this.urls.signStable(key) };
  }

  @Delete('me/avatar')
  async deleteMyAvatar(@CurrentUser() u: UserPrincipal, @ClientIp() ip: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.sub } });
    await this.prisma.user.update({ where: { id: u.sub }, data: { avatarUrl: null } });
    await this.dropOld(user.avatarUrl);
    await this.audit.user(u.sub, 'user.avatar_delete', 'user', u.sub, ip);
    return { ok: true, avatarUrl: null };
  }

  // ------------------------------------------------------------------ аватар питомца

  private async petForEdit(userId: string, petId: string) {
    const { pet, role } = await this.pets.assertAccess(userId, petId, true);
    if (role === 'caretaker') throw new ForbiddenException({ code: 'pet.role', message: 'Помощник не может менять аватар питомца' });
    return pet;
  }

  @Post('pets/:id/avatar')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX } }))
  async setPetAvatar(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @UploadedFile() file: Express.Multer.File, @ClientIp() ip: string) {
    const pet = await this.petForEdit(u.sub, id);
    const f = this.checkFile(file);
    const out = await this.images.avatar(f.buffer);
    const key = await this.storage.put(`pets/${id}/avatar`, 'avatar.webp', out.data);
    await this.prisma.pet.update({ where: { id }, data: { avatarUrl: key } });
    await this.dropOld(pet.avatarUrl);
    await this.audit.user(u.sub, 'pet.avatar_set', 'pet', id, ip);
    return { avatarUrl: this.urls.signStable(key) };
  }

  @Delete('pets/:id/avatar')
  async deletePetAvatar(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    const pet = await this.petForEdit(u.sub, id);
    await this.prisma.pet.update({ where: { id }, data: { avatarUrl: null } });
    await this.dropOld(pet.avatarUrl);
    await this.audit.user(u.sub, 'pet.avatar_delete', 'pet', id, ip);
    return { ok: true, avatarUrl: null };
  }
}
