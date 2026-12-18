import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { promises as fs } from 'fs';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { join } from 'path';
import { CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PetsService } from './pets.service';
import { CustomSkillInput, TRAINING_LIMITS, TrainingService } from './training.service';

const UUID = new ParseUUIDPipe();

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 2.9, «Тренировки»). Новый контроллер, чтобы не менять PetsController; маршруты не пересекаются с существующими.
 *  - POST /pets/:id/training/sessions/:sid/cancel            — отмена занятия { reason? }
 *  - GET  /pets/:id/training/sessions/:sid                   — занятие с файлами (ссылки подписаны)
 *  - POST /pets/:id/training/sessions/:sid/media             — multipart, поле file (+ durationSec для видео)
 *  - DELETE /pets/:id/training/sessions/:sid/media/:mid
 *  - GET/POST /training/skills/custom, PATCH/DELETE /training/skills/custom/:skillId — свои навыки
 *  - POST /pets/:id/training/plan/items, DELETE /pets/:id/training/plan/items/:itemId — добавить/убрать навык в плане
 * Файлы загружаются на диск во временный каталог (os.tmpdir()/hwp-upload), чтобы видео до 100 МБ не занимало память, и удаляются после обработки.
 * ВАЖНО для сервера: nginx client_max_body_size должен быть не меньше 100m (см. инструкцию по развёртыванию).
 */
@ApiTags('training')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller()
export class TrainingController {
  constructor(private pets: PetsService, private training: TrainingService) {}

  @Post('pets/:id/training/sessions/:sid/cancel')
  async cancel(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('sid', UUID) sid: string, @Body() b: { reason?: string }) {
    await this.pets.assertAccess(u.sub, id, true);
    return this.training.cancel(id, sid, b?.reason);
  }

  @Get('pets/:id/training/sessions/:sid')
  async detail(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('sid', UUID) sid: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.training.detail(id, sid);
  }

  @Post('pets/:id/training/sessions/:sid/media')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: join(tmpdir(), 'hwp-upload') }), limits: { fileSize: TRAINING_LIMITS.maxVideoBytes } }))
  async addMedia(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('sid', UUID) sid: string, @UploadedFile() file: Express.Multer.File, @Body() b: { durationSec?: string }) {
    if (!file) throw new BadRequestException({ code: 'file.required', message: 'Файл не передан (поле «file»)' });
    try {
      await this.pets.assertAccess(u.sub, id, true);
      return await this.training.addMedia(id, sid, file, b?.durationSec);
    } finally {
      await fs.unlink(file.path).catch(() => undefined);
    }
  }

  @Delete('pets/:id/training/sessions/:sid/media/:mid')
  async deleteMedia(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('sid', UUID) sid: string, @Param('mid', UUID) mid: string) {
    await this.pets.assertAccess(u.sub, id, true);
    return this.training.deleteMedia(id, sid, mid);
  }

  // ---------------------------------------------------------------- свои навыки
  @Get('training/skills/custom')
  listCustom(@CurrentUser() u: UserPrincipal) {
    return this.training.listCustom(u.sub);
  }

  @Post('training/skills/custom')
  createCustom(@CurrentUser() u: UserPrincipal, @Body() b: CustomSkillInput) {
    return this.training.createCustom(u.sub, b ?? {});
  }

  @Patch('training/skills/custom/:skillId')
  updateCustom(@CurrentUser() u: UserPrincipal, @Param('skillId', UUID) skillId: string, @Body() b: CustomSkillInput) {
    return this.training.updateCustom(u.sub, skillId, b ?? {});
  }

  @Delete('training/skills/custom/:skillId')
  deleteCustom(@CurrentUser() u: UserPrincipal, @Param('skillId', UUID) skillId: string) {
    return this.training.deleteCustom(u.sub, skillId);
  }

  // ---------------------------------------------------------------- план питомца
  @Post('pets/:id/training/plan/items')
  async addPlanItem(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { skillId: string; weekNumber?: number; targetReps?: number }) {
    await this.pets.assertAccess(u.sub, id, true);
    if (!b?.skillId) throw new BadRequestException({ code: 'skill.required', message: 'Укажите навык (skillId)' });
    return this.training.addPlanItem(id, u.sub, b);
  }

  @Delete('pets/:id/training/plan/items/:itemId')
  async removePlanItem(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('itemId', UUID) itemId: string) {
    await this.pets.assertAccess(u.sub, id, true);
    return this.training.removePlanItem(id, itemId);
  }
}
