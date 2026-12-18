import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PetInput, PetsService } from './pets.service';
import { ReportsService } from './reports.service';

const UUID = new ParseUUIDPipe();

/**
 * REST API питомцев для мобильного приложения и личного кабинета (/api/v1/pets/...).
 * Все методы требуют access-токен пользователя и проверяют доступ к питомцу (assertAccess).
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 2.10, «Питание»):
 *  - ИЗМЕНЕНО: GET :id/nutrition — в ответ добавлены пункты активного плана (plan.items), а отменённые кормления (FeedingLog.cancelledAt) не попадают в feedingsToday.
 *  - ИЗМЕНЕНО: POST :id/nutrition/calc с save = true не затирает активный РУЧНОЙ план (manualOverride): возвращается ошибка nutrition.manual_plan;
 *    чтобы сохранить автоматический расчёт, ручной план нужно снять (DELETE /pets/:id/nutrition/plan, см. NutritionController).
 *  - Остальное без изменений. Тренировки (отмена занятий, файлы, свои навыки) и питание (план из пунктов, отмена кормлений) вынесены в TrainingController и NutritionController.
 */
@ApiTags('pets')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('pets')
export class PetsController {
  constructor(private pets: PetsService, private prisma: PrismaService, private reports: ReportsService, private storage: StorageService) {}

  // ---------------------------------------------------------------- карточка
  @Get()
  list(@CurrentUser() u: UserPrincipal, @Query('archived') archived?: string) {
    return this.pets.list(u.sub, archived === 'true');
  }

  @Post()
  create(@CurrentUser() u: UserPrincipal, @Body() dto: PetInput) {
    return this.pets.create(u.sub, dto);
  }

  @Get(':id')
  get(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    return this.pets.get(u.sub, id);
  }

  @Patch(':id')
  async update(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() dto: Partial<PetInput>) {
    const { role } = await this.pets.assertAccess(u.sub, id, true);
    return this.pets.update(id, dto, u.sub, role);
  }

  @Post(':id/archive')
  async archive(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { archived: boolean }) {
    await this.ownerOnly(u.sub, id);
    return this.pets.archive(id, b.archived ?? true);
  }

  /** Удаление — двухшаговое на клиенте (ввод слова УДАЛИТЬ), здесь — подтверждение словом */
  @Delete(':id')
  async remove(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Query('confirm') confirm: string) {
    await this.ownerOnly(u.sub, id);
    if (!['УДАЛИТЬ', 'DELETE'].includes(confirm)) throw new BadRequestException({ code: 'pet.confirm', message: 'Введите слово УДАЛИТЬ для подтверждения' });
    await this.pets.softDelete(id);
    return { ok: true, restoreUntil: new Date(Date.now() + 30 * 86_400_000) };
  }

  private async ownerOnly(userId: string, petId: string) {
    const { role } = await this.pets.assertAccess(userId, petId, true);
    if (role !== 'owner') throw new BadRequestException({ code: 'pet.owner_only', message: 'Действие доступно только владельцу' });
  }

  // ---------------------------------------------------------------- вес
  @Get(':id/weights')
  async weights(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.reports.weightSeries(id);
  }

  @Post(':id/weights')
  async addWeight(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { weightKg: number; measuredAt?: string; bcsScore?: number; note?: string; clientUuid?: string }) {
    await this.pets.assertAccess(u.sub, id, true);
    if (!(b.weightKg >= 0.2 && b.weightKg <= 120)) throw new BadRequestException({ code: 'pet.weight', message: 'Вес: от 0.2 до 120 кг' });
    const measuredAt = b.measuredAt ? new Date(b.measuredAt) : new Date();
    if (measuredAt > new Date(Date.now() + 86_400_000)) throw new BadRequestException({ code: 'weight.future', message: 'Дата взвешивания не может быть в будущем' });
    if (b.clientUuid) {
      const ex = await this.prisma.petWeightLog.findUnique({ where: { clientUuid: b.clientUuid } });
      if (ex) return ex;
    }
    const log = await this.prisma.petWeightLog.create({ data: { petId: id, weightKg: b.weightKg, measuredAt, bcsScore: b.bcsScore, note: b.note, clientUuid: b.clientUuid, recordedByUserId: u.sub } });
    const last = await this.prisma.petWeightLog.findFirst({ where: { petId: id }, orderBy: [{ measuredAt: 'desc' }, { createdAt: 'desc' }] });
    await this.pets.update(id, { currentWeightKg: Number(last!.weightKg) }, u.sub).catch(() => undefined);
    return log;
  }

  @Delete(':id/weights/:wid')
  async delWeight(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('wid', UUID) wid: string) {
    await this.pets.assertAccess(u.sub, id, true);
    await this.prisma.petWeightLog.deleteMany({ where: { id: wid, petId: id } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- прививки и обработки
  @Get(':id/vaccinations')
  async vaccinations(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    await this.reports.refreshOverdue(id);
    return this.prisma.petVaccination.findMany({ where: { petId: id }, orderBy: { plannedDate: 'asc' } });
  }

  @Post(':id/vaccinations')
  async addVaccination(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    await this.pets.assertAccess(u.sub, id, true);
    return this.prisma.petVaccination.create({
      data: {
        petId: id, title: b.title, vaccineTypeId: b.vaccineTypeId, status: b.performedDate ? 'done' : 'planned', plannedDate: b.plannedDate ? new Date(b.plannedDate) : b.performedDate ? new Date(b.performedDate) : null,
        performedDate: b.performedDate ? new Date(b.performedDate) : null, productName: b.productName, batchNumber: b.batchNumber, clinicName: b.clinicName, vetName: b.vetName,
        nextDueDate: b.nextDueDate ? new Date(b.nextDueDate) : null, note: b.note, source: 'manual', recordedByUserId: u.sub,
      },
    });
  }

  /** Отметка: done (с датой и препаратом) или skipped (обязательна причина) */
  @Patch(':id/vaccinations/:vid')
  async updVaccination(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('vid', UUID) vid: string, @Body() b: any) {
    await this.pets.assertAccess(u.sub, id, true);
    if (b.status === 'skipped' && !b.skipReason) throw new BadRequestException({ code: 'vaccination.skip_reason', message: 'Укажите причину пропуска' });
    const v = await this.prisma.petVaccination.findFirstOrThrow({ where: { id: vid, petId: id } });
    return this.prisma.petVaccination.update({
      where: { id: v.id },
      data: {
        status: b.status, performedDate: b.status === 'done' ? new Date(b.performedDate ?? Date.now()) : undefined, productName: b.productName, batchNumber: b.batchNumber,
        clinicName: b.clinicName, vetName: b.vetName, skipReason: b.skipReason, note: b.note, plannedDate: b.plannedDate ? new Date(b.plannedDate) : undefined, recordedByUserId: u.sub,
      },
    });
  }

  @Get(':id/treatments')
  async treatments(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.prisma.petParasiteTreatment.findMany({ where: { petId: id }, include: { product: true }, orderBy: { plannedDate: 'desc' } });
  }

  @Post(':id/treatments')
  async addTreatment(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    await this.pets.assertAccess(u.sub, id, true);
    const product = b.productId ? await this.prisma.parasiteProduct.findUnique({ where: { id: b.productId } }) : null;
    const performed = b.performedDate ? new Date(b.performedDate) : null;
    return this.prisma.petParasiteTreatment.create({
      data: {
        petId: id, productId: product?.id, target: b.target ?? product?.spectrum ?? [], status: performed ? 'done' : 'planned', plannedDate: b.plannedDate ? new Date(b.plannedDate) : performed,
        performedDate: performed, nextDueDate: performed && product ? new Date(performed.getTime() + product.durationDays * 86_400_000) : null, note: b.note,
      },
    });
  }

  // ---------------------------------------------------------------- лекарства
  @Get(':id/medications')
  async meds(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    const courses = await this.prisma.medCourse.findMany({ where: { petId: id }, include: { medication: true }, orderBy: { createdAt: 'desc' } });
    return Promise.all(courses.map(async (c) => {
      const [done, missed, total] = await Promise.all([
        this.prisma.medAdministration.count({ where: { courseId: c.id, status: 'done' } }),
        this.prisma.medAdministration.count({ where: { courseId: c.id, status: { in: ['missed', 'skipped'] } } }),
        this.prisma.medAdministration.count({ where: { courseId: c.id } }),
      ]);
      return { ...c, doseValue: Number(c.doseValue), stats: { done, missed, total, adherencePct: done + missed ? Math.round((done / (done + missed)) * 100) : null } };
    }));
  }

  /** Мастер курса (ТЗ §2.6.3): препарат → доза → расписание → длительность → напоминания */
  @Post(':id/medications')
  async addCourse(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    await this.pets.assertAccess(u.sub, id, true);
    if (!b.medicationId && !b.customName) throw new BadRequestException({ code: 'med.name', message: 'Выберите препарат или введите название' });
    if (!b.isPrn && !(b.timesLocal?.length >= 1 && b.timesLocal.length <= 6)) throw new BadRequestException({ code: 'med.times', message: 'Укажите от 1 до 6 приёмов в день' });
    const start = b.startDate ? new Date(b.startDate) : new Date();
    const end = b.endDate ? new Date(b.endDate) : b.durationDays ? new Date(start.getTime() + (b.durationDays - 1) * 86_400_000) : null;
    const c = await this.prisma.medCourse.create({
      data: { petId: id, medicationId: b.medicationId, customName: b.customName, doseValue: b.doseValue ?? 1, doseUnit: b.doseUnit ?? 'tab', timesLocal: b.timesLocal ?? [], withFood: !!b.withFood, startDate: start, endDate: end, isPrn: !!b.isPrn, isCritical: !!b.isCritical, note: b.note },
    });
    await this.pets.scheduleAdministrations(c.id);
    return c;
  }

  @Patch(':id/medications/:cid')
  async updCourse(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('cid', UUID) cid: string, @Body() b: { status?: string; note?: string }) {
    await this.pets.assertAccess(u.sub, id, true);
    const c = await this.prisma.medCourse.findFirstOrThrow({ where: { id: cid, petId: id } });
    if (b.status === 'cancelled' || b.status === 'completed') await this.prisma.medAdministration.deleteMany({ where: { courseId: c.id, status: 'pending', scheduledAt: { gt: new Date() } } });
    return this.prisma.medCourse.update({ where: { id: c.id }, data: { status: b.status, note: b.note } });
  }

  /** Приёмы за период (по умолчанию сегодня ± сутки) — для экрана «Сегодня» и карточки курса */
  @Get(':id/administrations')
  async administrations(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Query('from') from?: string, @Query('to') to?: string) {
    await this.pets.assertAccess(u.sub, id);
    const f = from ? new Date(from) : new Date(Date.now() - 12 * 3600_000);
    const t = to ? new Date(to) : new Date(Date.now() + 36 * 3600_000);
    return this.prisma.medAdministration.findMany({ where: { petId: id, scheduledAt: { gte: f, lte: t } }, include: { course: { include: { medication: true } } }, orderBy: { scheduledAt: 'asc' } });
  }

  /** «Дано» / «Пропущено» (причина) / «Отложено» */
  @Post(':id/administrations/:aid')
  async markAdministration(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('aid', UUID) aid: string, @Body() b: { status: 'done' | 'missed' | 'snoozed' | 'skipped'; skipReason?: string; snoozeMin?: number }) {
    await this.pets.assertAccess(u.sub, id, true);
    const a = await this.prisma.medAdministration.findFirstOrThrow({ where: { id: aid, petId: id } });
    if (b.status === 'skipped' && !b.skipReason) throw new BadRequestException({ code: 'med.skip_reason', message: 'Укажите причину пропуска' });
    const upd = await this.prisma.medAdministration.update({
      where: { id: a.id },
      data: { status: b.status, actualAt: b.status === 'done' ? new Date() : null, skipReason: b.skipReason, recordedByUserId: u.sub, scheduledAt: b.status === 'snoozed' ? new Date(Date.now() + (b.snoozeMin ?? 30) * 60_000) : undefined },
    });
    if (b.status === 'done') await this.prisma.activityLog.create({ data: { petId: id, type: 'medication' } });
    return upd;
  }

  // ---------------------------------------------------------------- питание
  @Get(':id/nutrition')
  async nutrition(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    const plan = await this.prisma.nutritionPlan.findFirst({ where: { petId: id, isActive: true }, include: { foodProduct: true } });
    // v0.2.0 ДОБАВЛЕНО (2.10): пункты активного плана
    const items = plan ? await this.prisma.nutritionPlanItem.findMany({ where: { planId: plan.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }) : [];
    const calcNow = await this.pets.nutritionCalc(id, { foodProductId: plan?.foodProductId ?? undefined, kcalPer100g: plan?.customKcalPer100g ? Number(plan.customKcalPer100g) : undefined, goal: (plan?.goal as any) ?? 'maintain' });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    // v0.2.0 ИЗМЕНЕНО (2.10): отменённые кормления не показываются
    const feedingsToday = await this.prisma.feedingLog.findMany({ where: { petId: id, fedAt: { gte: today }, cancelledAt: null }, orderBy: { fedAt: 'asc' } });
    return { plan: plan ? { ...plan, items } : null, calc: calcNow, feedingsToday };
  }

  @Post(':id/nutrition/calc')
  async nutritionCalc(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { foodProductId?: string; kcalPer100g?: number; goal?: 'maintain' | 'lose' | 'gain'; save?: boolean }) {
    await this.pets.assertAccess(u.sub, id, !!b.save);
    if (b.save) {
      // v0.2.0 ДОБАВЛЕНО (2.10): автоматический расчёт не должен молча затирать ручной план
      const manual = await this.prisma.nutritionPlan.findFirst({ where: { petId: id, isActive: true, manualOverride: true } });
      if (manual) throw new BadRequestException({ code: 'nutrition.manual_plan', message: 'Активен ручной план питания. Снимите его (DELETE /pets/:id/nutrition/plan), чтобы сохранить автоматический расчёт' });
    }
    return this.pets.nutritionCalc(id, b);
  }

  @Post(':id/feedings')
  async feeding(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { grams?: number; appetite?: string; note?: string }) {
    await this.pets.assertAccess(u.sub, id, true);
    await this.prisma.activityLog.create({ data: { petId: id, type: 'feeding' } });
    return this.prisma.feedingLog.create({ data: { petId: id, grams: b.grams, appetite: b.appetite, note: b.note } });
  }

  // ---------------------------------------------------------------- дрессировка
  @Get(':id/training')
  async training(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.pets.training(id);
  }

  @Post(':id/training/rebuild')
  async rebuild(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id, true);
    await this.pets.rebuildTrainingPlan(id);
    return this.pets.training(id);
  }

  @Get(':id/training/sessions')
  async sessions(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.prisma.trainingSession.findMany({ where: { petId: id }, orderBy: { startedAt: 'desc' }, take: 100 });
  }

  @Post(':id/training/sessions')
  async logSession(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: any) {
    await this.pets.assertAccess(u.sub, id, true);
    if (!(b.durationMin > 0 && b.durationMin <= 240)) throw new BadRequestException({ code: 'training.duration', message: 'Длительность: 1–240 минут' });
    return this.pets.logTrainingSession(id, u.sub, b);
  }

  // ---------------------------------------------------------------- прогулки/активность
  @Post(':id/activity')
  async activity(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: { type: string; durationMin?: number; note?: string }) {
    await this.pets.assertAccess(u.sub, id, true);
    return this.prisma.activityLog.create({ data: { petId: id, type: b.type ?? 'walk', durationMin: b.durationMin, note: b.note } });
  }

  // ---------------------------------------------------------------- документы (ветпаспорт)
  @Get(':id/documents')
  async docs(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.prisma.vetDocument.findMany({ where: { petId: id }, orderBy: { createdAt: 'desc' } });
  }

  /** Загрузка: JPEG/PNG/WebP/HEIC/PDF ≤25 МБ, ≤500 файлов на питомца (ТЗ §2.6.4) */
  @Post(':id/documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @UploadedFile() file: Express.Multer.File, @Body() b: { docType?: string; docDate?: string; clinicName?: string; note?: string }) {
    await this.pets.assertAccess(u.sub, id, true);
    if (!file) throw new BadRequestException({ code: 'doc.file', message: 'Файл не передан' });
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) throw new BadRequestException({ code: 'doc.type', message: 'Допустимы JPEG, PNG, WebP, HEIC, PDF' });
    if ((await this.prisma.vetDocument.count({ where: { petId: id } })) >= 500) throw new BadRequestException({ code: 'quota.documents', message: 'Лимит 500 документов на питомца' });
    const key = await this.storage.put(`pets/${id}/docs`, file.originalname, file.buffer);
    await this.prisma.user.update({ where: { id: u.sub }, data: { storageUsedBytes: { increment: file.size } } });
    return this.prisma.vetDocument.create({ data: { petId: id, fileKey: key, fileName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, docType: b.docType ?? 'other', docDate: b.docDate ? new Date(b.docDate) : null, clinicName: b.clinicName, note: b.note } });
  }

  @Get(':id/documents/:docId/file')
  async file(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('docId', UUID) docId: string, @Res() res: Response) {
    await this.pets.assertAccess(u.sub, id);
    const d = await this.prisma.vetDocument.findFirstOrThrow({ where: { id: docId, petId: id } });
    res.setHeader('Content-Type', d.mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(d.fileName)}`);
    res.send(await this.storage.get(d.fileKey));
  }

  @Delete(':id/documents/:docId')
  async delDoc(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('docId', UUID) docId: string) {
    await this.pets.assertAccess(u.sub, id, true);
    const d = await this.prisma.vetDocument.findFirstOrThrow({ where: { id: docId, petId: id } });
    await this.storage.remove(d.fileKey);
    await this.prisma.vetDocument.delete({ where: { id: d.id } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- отчётность
  @Get(':id/report')
  async report(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Query('period') period = 'month') {
    await this.pets.assertAccess(u.sub, id);
    return this.reports.petReport(id, u.sub, period);
  }

  /** Экспорт CSV (UTF-8 BOM, разделитель «;» — ТЗ §2.9) */
  @Get(':id/export.csv')
  async exportCsv(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Res() res: Response) {
    await this.pets.assertAccess(u.sub, id);
    const csv = await this.reports.csv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pet-${id.slice(0, 8)}.csv"`);
    res.send('\uFEFF' + csv);
  }
}
