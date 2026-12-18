import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { promisify } from 'util';
import * as calc from '../../domain/pet-calc';
import { PrismaService } from '../../prisma/prisma.service';
import { ImageService } from '../storage/image.service';
import { SignedUrlService } from '../storage/signed-url.service';
import { StorageService } from '../storage/storage.service';

const exec = promisify(execFile);

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 2.9, «Тренировки»):
 *  - Отмена занятия: статус cancelled + cancelledAt; прогресс по навыку пересчитывается по оставшимся занятиям; запись в ActivityLog (для heatmap) удаляется.
 *  - Медиа занятия (TrainingMedia): до 10 фото (JPEG/PNG/WebP ≤10 МБ → WebP ≤2048 px) и видео до 3 минут (≤100 МБ).
 *    Длительность видео проверяется ffprobe, если он установлен на сервере (apk add ffmpeg / apt install ffmpeg); если ffprobe нет — берётся значение durationSec от клиента.
 *    Видео не перекодируется (для этого нужен ffmpeg): приложение должно сжимать видео до 720p перед отправкой.
 *    В правках не указано, сколько видео можно прикрепить к одному занятию — принято 1 (константа TRAINING_LIMITS.maxVideosPerSession); 200 видео на питомца — из ТЗ.
 *    Квота хранилища (User.storageUsedBytes) расходуется у ВЛАДЕЛЬЦА питомца; у питомца без владельца (приют) квота не учитывается.
 *  - Свои навыки пользователя: Skill.isCustom = true, createdByUserId, isPublished = false (в общий каталог и автогенерацию плана не попадают).
 *    Их можно добавить в план питомца (TrainingPlanItem); при пересборке плана они сохраняются (см. PetsService.rebuildTrainingPlan).
 *    Ссылка на видео навыка — только Rutube или VK.
 */
export const TRAINING_LIMITS = {
  maxPhotos: 10,
  maxVideosPerSession: 1,
  maxVideosPerPet: 200,
  maxVideoSec: 180,
  maxPhotoBytes: 10 * 1024 * 1024,
  maxVideoBytes: 100 * 1024 * 1024,
  maxCustomSkills: 50,
};
const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_MIME = ['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'];
const VIDEO_HOSTS = ['rutube.ru', 'vk.com', 'vk.ru', 'vkvideo.ru'];

export interface CustomSkillInput {
  nameRu?: string;
  category?: string;
  descriptionRu?: string | null;
  stepsRu?: string[];
  videoUrl?: string | null;
}

@Injectable()
export class TrainingService {
  constructor(private prisma: PrismaService, private images: ImageService, private storage: StorageService, private urls: SignedUrlService) {}

  // ---------------------------------------------------------------- занятия

  private async session(petId: string, sid: string) {
    const s = await this.prisma.trainingSession.findFirst({ where: { id: sid, petId } });
    if (!s) throw new NotFoundException({ code: 'training.session_not_found', message: 'Занятие не найдено' });
    return s;
  }

  mediaView(m: { id: string; kind: string; fileName: string; mimeType: string; sizeBytes: number; durationSec: number | null; fileKey: string }) {
    return { id: m.id, kind: m.kind, fileName: m.fileName, mimeType: m.mimeType, sizeBytes: m.sizeBytes, durationSec: m.durationSec, url: this.urls.signStable(m.fileKey, 7200) };
  }

  async detail(petId: string, sid: string) {
    const s = await this.session(petId, sid);
    const media = await this.prisma.trainingMedia.findMany({ where: { sessionId: s.id }, orderBy: { createdAt: 'asc' } });
    return { ...s, media: media.map((m) => this.mediaView(m)) };
  }

  /** Отмена занятия (не удаление: запись остаётся со статусом cancelled) */
  async cancel(petId: string, sid: string, reason?: string) {
    const s = await this.session(petId, sid);
    if (s.status === 'cancelled') return this.detail(petId, sid);
    const note = reason?.trim() ? [s.note, `[Отменено: ${reason.trim().slice(0, 200)}]`].filter(Boolean).join('\n') : s.note;
    await this.prisma.trainingSession.update({ where: { id: s.id }, data: { status: 'cancelled', cancelledAt: new Date(), note } });
    if (s.skillId) await this.recomputeProgress(petId, s.skillId);
    // запись активности создаётся сразу после занятия — ищем её в окне ±1 минута от создания занятия
    const act = await this.prisma.activityLog.findFirst({
      where: { petId, type: 'training', durationMin: s.durationMin, startedAt: { gte: new Date(s.createdAt.getTime() - 60_000), lte: new Date(s.createdAt.getTime() + 60_000) } },
    });
    if (act) await this.prisma.activityLog.delete({ where: { id: act.id } });
    return this.detail(petId, sid);
  }

  /** Пересчёт прогресса навыка по неотменённым занятиям (та же логика, что в PetsService.logTrainingSession) */
  private async recomputeProgress(petId: string, skillId: string) {
    const prev = await this.prisma.petSkillProgress.findUnique({ where: { petId_skillId: { petId, skillId } } });
    if (!prev) return;
    const sessions = await this.prisma.trainingSession.findMany({ where: { petId, skillId, status: { not: 'cancelled' } }, select: { successLevel: true, locationTag: true, startedAt: true } });
    if (!sessions.length) {
      await this.prisma.petSkillProgress.update({ where: { id: prev.id }, data: { status: 'not_started', successCount: 0, sessionsCount: 0, locations: [], learnedAt: null, masteredAt: null, lastPracticeAt: null } });
      return;
    }
    const ok = sessions.filter((x) => x.successLevel >= 4);
    const successCount = ok.length;
    const locations = Array.from(new Set(ok.map((x) => x.locationTag).filter((x): x is string => !!x)));
    const status = successCount === 0 ? 'in_progress' : calc.skillStatus(successCount, locations.length);
    const last = sessions.reduce((a, b) => (a.startedAt > b.startedAt ? a : b)).startedAt;
    await this.prisma.petSkillProgress.update({
      where: { id: prev.id },
      data: {
        status, successCount, sessionsCount: sessions.length, locations, lastPracticeAt: last,
        learnedAt: status === 'learned' || status === 'mastered' ? prev.learnedAt ?? last : null,
        masteredAt: status === 'mastered' ? prev.masteredAt ?? last : null,
      },
    });
  }

  // ---------------------------------------------------------------- медиа занятия

  private async videoDuration(path: string, raw?: string): Promise<number> {
    let sec: number | null = null;
    try {
      const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], { timeout: 15_000 });
      const d = parseFloat(String(stdout).trim());
      if (Number.isFinite(d)) sec = Math.ceil(d);
    } catch {
      // ffprobe не установлен или не смог прочитать файл — используем значение клиента
    }
    if (sec === null) {
      const c = Number(raw);
      if (!Number.isFinite(c) || c < 1) throw new BadRequestException({ code: 'video.duration', message: 'Укажите длительность видео в секундах (поле durationSec)' });
      sec = Math.ceil(c);
    }
    if (sec > TRAINING_LIMITS.maxVideoSec) throw new BadRequestException({ code: 'video.too_long', message: 'Видео не должно быть длиннее 3 минут' });
    return sec;
  }

  async addMedia(petId: string, sid: string, file: Express.Multer.File, durationRaw?: string) {
    const L = TRAINING_LIMITS;
    const s = await this.session(petId, sid);
    if (s.status === 'cancelled') throw new BadRequestException({ code: 'training.cancelled', message: 'Занятие отменено — файлы добавлять нельзя' });
    const isPhoto = PHOTO_MIME.includes(file.mimetype);
    const isVideo = VIDEO_MIME.includes(file.mimetype);
    if (!isPhoto && !isVideo) throw new BadRequestException({ code: 'media.type', message: 'Фото: JPEG, PNG, WebP. Видео: MP4, MOV, WebM, 3GP' });
    const existing = await this.prisma.trainingMedia.findMany({ where: { sessionId: s.id }, select: { kind: true } });
    let data: Buffer;
    let name: string;
    let mime: string;
    let durationSec: number | null = null;
    if (isPhoto) {
      if (file.size > L.maxPhotoBytes) throw new BadRequestException({ code: 'photo.size', message: 'Фото не больше 10 МБ' });
      if (existing.filter((m) => m.kind === 'photo').length >= L.maxPhotos) throw new BadRequestException({ code: 'photo.limit', message: 'К занятию можно добавить не более 10 фото' });
      const out = await this.images.photo(await fs.readFile(file.path));
      data = out.data; name = 'photo.webp'; mime = 'image/webp';
    } else {
      if (file.size > L.maxVideoBytes) throw new BadRequestException({ code: 'video.size', message: 'Видео не больше 100 МБ' });
      if (existing.filter((m) => m.kind === 'video').length >= L.maxVideosPerSession) throw new BadRequestException({ code: 'video.limit', message: 'К занятию можно добавить одно видео' });
      const ids = (await this.prisma.trainingSession.findMany({ where: { petId }, select: { id: true } })).map((x) => x.id);
      if ((await this.prisma.trainingMedia.count({ where: { kind: 'video', sessionId: { in: ids } } })) >= L.maxVideosPerPet) throw new BadRequestException({ code: 'video.pet_limit', message: 'Лимит 200 видео на питомца' });
      durationSec = await this.videoDuration(file.path, durationRaw);
      data = await fs.readFile(file.path); name = file.originalname; mime = file.mimetype;
    }
    const size = data.length;
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, select: { ownerUserId: true } });
    if (pet.ownerUserId) {
      const owner = await this.prisma.user.findUniqueOrThrow({ where: { id: pet.ownerUserId } });
      if (Number(owner.storageUsedBytes) + size > Number(owner.storageQuotaBytes)) throw new BadRequestException({ code: 'quota.storage', message: 'Недостаточно места в хранилище (2 ГБ на аккаунт)' });
    }
    const key = await this.storage.put(`pets/${petId}/training/${s.id}`, name, data);
    let rec;
    try {
      rec = await this.prisma.trainingMedia.create({ data: { sessionId: s.id, kind: isPhoto ? 'photo' : 'video', fileKey: key, fileName: name === 'photo.webp' ? file.originalname.slice(0, 200) : name.slice(0, 200), mimeType: mime, sizeBytes: size, durationSec } });
    } catch (e) {
      await this.storage.remove(key).catch(() => undefined);
      throw e;
    }
    if (pet.ownerUserId) await this.prisma.user.update({ where: { id: pet.ownerUserId }, data: { storageUsedBytes: { increment: size } } });
    return this.mediaView(rec);
  }

  async deleteMedia(petId: string, sid: string, mid: string) {
    const s = await this.session(petId, sid);
    const m = await this.prisma.trainingMedia.findFirst({ where: { id: mid, sessionId: s.id } });
    if (!m) throw new NotFoundException({ code: 'media.not_found', message: 'Файл не найден' });
    await this.storage.remove(m.fileKey).catch(() => undefined);
    await this.prisma.trainingMedia.delete({ where: { id: m.id } });
    const pet = await this.prisma.pet.findUnique({ where: { id: petId }, select: { ownerUserId: true } });
    if (pet?.ownerUserId) await this.prisma.user.updateMany({ where: { id: pet.ownerUserId, storageUsedBytes: { gte: BigInt(m.sizeBytes) } }, data: { storageUsedBytes: { decrement: BigInt(m.sizeBytes) } } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- свои навыки

  private videoUrl(v: string | null | undefined): string | null {
    if (!v) return null;
    let u: URL;
    try { u = new URL(v); } catch { u = null as any; }
    const ok = u && ['http:', 'https:'].includes(u.protocol) && v.length <= 500 && VIDEO_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
    if (!ok) throw new BadRequestException({ code: 'skill.video', message: 'Ссылка на видео — только Rutube или VK, например https://rutube.ru/video/<id>/' });
    return u.toString();
  }

  private cleanSkill(dto: CustomSkillInput, partial: boolean) {
    const out: { nameRu?: string; category?: string; descriptionRu?: string | null; stepsRu?: string[]; videoUrl?: string | null } = {};
    if (!partial || dto.nameRu !== undefined) {
      const n = (dto.nameRu ?? '').trim();
      if (n.length < 2 || n.length > 60) throw new BadRequestException({ code: 'skill.name', message: 'Название навыка: от 2 до 60 символов' });
      out.nameRu = n;
    }
    if (dto.descriptionRu !== undefined) {
      const d = (dto.descriptionRu ?? '').trim();
      if (d.length > 1000) throw new BadRequestException({ code: 'skill.description', message: 'Описание: не более 1000 символов' });
      out.descriptionRu = d || null;
    }
    if (dto.stepsRu !== undefined) {
      if (!Array.isArray(dto.stepsRu) || dto.stepsRu.length > 10 || dto.stepsRu.some((x) => typeof x !== 'string' || x.length > 300)) throw new BadRequestException({ code: 'skill.steps', message: 'Шаги: не более 10, каждый до 300 символов' });
      out.stepsRu = dto.stepsRu.map((x) => x.trim()).filter(Boolean);
    }
    if (dto.category !== undefined) out.category = (dto.category || 'custom').trim().slice(0, 40) || 'custom';
    if (dto.videoUrl !== undefined) out.videoUrl = this.videoUrl(dto.videoUrl);
    return out;
  }

  listCustom(userId: string) {
    return this.prisma.skill.findMany({ where: { isCustom: true, createdByUserId: userId }, orderBy: { nameRu: 'asc' } });
  }

  async createCustom(userId: string, dto: CustomSkillInput) {
    const data = this.cleanSkill(dto, false);
    if ((await this.prisma.skill.count({ where: { isCustom: true, createdByUserId: userId } })) >= TRAINING_LIMITS.maxCustomSkills) {
      throw new BadRequestException({ code: 'quota.custom_skills', message: 'Можно создать до 50 своих навыков' });
    }
    return this.prisma.skill.create({
      data: { code: `custom-${randomUUID().slice(0, 8)}`, nameRu: data.nameRu!, category: data.category ?? 'custom', difficulty: 1, minAgeMonths: 0, descriptionRu: data.descriptionRu, stepsRu: data.stepsRu ?? [], videoUrl: data.videoUrl, isPublished: false, isCustom: true, createdByUserId: userId },
    });
  }

  private async ownCustom(userId: string, skillId: string) {
    const s = await this.prisma.skill.findFirst({ where: { id: skillId, isCustom: true, createdByUserId: userId } });
    if (!s) throw new NotFoundException({ code: 'skill.not_found', message: 'Навык не найден' });
    return s;
  }

  async updateCustom(userId: string, skillId: string, dto: CustomSkillInput) {
    await this.ownCustom(userId, skillId);
    return this.prisma.skill.update({ where: { id: skillId }, data: this.cleanSkill(dto, true) });
  }

  async deleteCustom(userId: string, skillId: string) {
    await this.ownCustom(userId, skillId);
    const [a, b, c] = await Promise.all([
      this.prisma.trainingSession.count({ where: { skillId } }),
      this.prisma.petSkillProgress.count({ where: { skillId } }),
      this.prisma.trainingPlanItem.count({ where: { skillId } }),
    ]);
    if (a + b + c > 0) throw new BadRequestException({ code: 'skill.in_use', message: 'Навык уже используется в плане или занятиях — удалить нельзя' });
    await this.prisma.skill.delete({ where: { id: skillId } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- план питомца

  async addPlanItem(petId: string, userId: string, dto: { skillId: string; weekNumber?: number; targetReps?: number }) {
    const plan = await this.prisma.trainingPlan.findFirst({ where: { petId, status: 'active' }, orderBy: { createdAt: 'desc' } });
    if (!plan) throw new BadRequestException({ code: 'training.no_plan', message: 'Активного плана нет — сначала пересоберите план' });
    const skill = await this.prisma.skill.findFirst({ where: { id: dto.skillId, OR: [{ isPublished: true }, { createdByUserId: userId }] } });
    if (!skill) throw new NotFoundException({ code: 'skill.not_found', message: 'Навык не найден' });
    if (await this.prisma.trainingPlanItem.findFirst({ where: { planId: plan.id, skillId: skill.id } })) throw new BadRequestException({ code: 'training.skill_in_plan', message: 'Навык уже есть в плане' });
    const max = await this.prisma.trainingPlanItem.aggregate({ where: { planId: plan.id }, _max: { orderIndex: true } });
    const week = Math.min(Math.max(Math.round(dto.weekNumber ?? 1), 1), 52);
    const reps = Math.min(Math.max(Math.round(dto.targetReps ?? 10), 1), 200);
    return this.prisma.trainingPlanItem.create({ data: { planId: plan.id, skillId: skill.id, weekNumber: week, orderIndex: (max._max.orderIndex ?? 0) + 1, targetReps: reps }, include: { skill: true } });
  }

  async removePlanItem(petId: string, itemId: string) {
    const planIds = (await this.prisma.trainingPlan.findMany({ where: { petId }, select: { id: true } })).map((p) => p.id);
    const item = await this.prisma.trainingPlanItem.findFirst({ where: { id: itemId, planId: { in: planIds } } });
    if (!item) throw new NotFoundException({ code: 'training.item_not_found', message: 'Пункт плана не найден' });
    await this.prisma.trainingPlanItem.delete({ where: { id: item.id } });
    return { ok: true };
  }
}
