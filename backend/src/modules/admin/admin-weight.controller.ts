import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin, Perm, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import * as calc from '../../domain/pet-calc';
import { buildWeightFormula, DEFAULT_WEIGHT_PARAMS, WeightParams, ZONE_LABELS_RU } from '../../domain/weight-params';
import { PrismaService } from '../../prisma/prisma.service';
import { PetsService } from '../pets/pets.service';
import { WeightParamsService } from '../pets/weight-params.service';

const UUID = new ParseUUIDPipe();

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Расчёт веса питомца для администратора (правки от 18.12.2026):
 *  - GET  /admin/calc/weight          — текущие параметры, значения по умолчанию, описание формулы.
 *  - PUT  /admin/calc/weight          — редактирование (пороги отклонения, коридор нормы, таблицы роста). Право calc.edit, нужна причина, пишется в аудит.
 *  - POST /admin/calc/weight/reset    — вернуть значения по умолчанию.
 *  - GET  /admin/pets/:id/weight-analysis — вес питомца: текущий, ожидаемый (p50), коридор, отклонение, зона (норма / избыточный вес /
 *    ожирение / недобор / критический недобор), формула по шагам с подставленными числами, история веса.
 * Расчёт в карточке пользователя (PetsService.get) теперь тоже берёт параметры из БД — правка в админке влияет на web.
 * ВНИМАНИЕ: мобильное приложение считает вес локально (PetCalc.kt) со своими константами — подключение к этим параметрам в этапе 4.
 */
@ApiTags('admin-weight')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminWeightController {
  constructor(private prisma: PrismaService, private audit: AuditService, private params: WeightParamsService, private pets: PetsService) {}

  @Get('calc/weight')
  @Roles('manager', 'veterinarian', 'support', 'analyst')
  @Perm('calc.read', 'calc.edit')
  async getParams() {
    return {
      params: await this.params.get(),
      defaults: DEFAULT_WEIGHT_PARAMS,
      zoneLabels: ZONE_LABELS_RU,
      description: [
        'Ожидаемый вес p50 = взрослый вес породы (медиана по полу; для метиса — введённый вводом) × доля роста по возрасту (таблица роста размерного класса, линейная интерполяция). Если для породы загружены ветеринарные нормы (BreedNorm) — берётся p50 из них.',
        'Коридор нормы: p3, p25, p75, p97 = p50 × коэффициенты из параметров.',
        'Отклонение = (вес − p50) ÷ p50 × 100%. Зоны: выше порога «ожирение» — ожирение; выше «избыточный вес» — избыточный вес; ниже «недобор» — недобор; ниже «критический» — критический недобор.',
      ],
    };
  }

  @Put('calc/weight')
  @Roles('veterinarian', 'manager')
  @Perm('calc.edit')
  async saveParams(@CurrentAdmin() a: AdminPrincipal, @Body() b: Partial<WeightParams> & { reason?: string }, @ClientIp() ip: string) {
    if (!b.reason || b.reason.trim().length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину изменения (не короче 5 символов)' });
    if (!b.zones && !b.corridor && !b.growth) throw new BadRequestException({ code: 'calc.empty', message: 'Передайте zones, corridor или growth' });
    try {
      const { before, after } = await this.params.save({ zones: b.zones, corridor: b.corridor, growth: b.growth });
      await this.audit.admin(a, 'calc.weight_update', 'calc', 'weight', { before, after }, b.reason, ip);
      return { ok: true, params: after };
    } catch (e) {
      throw new BadRequestException({ code: 'calc.invalid', message: (e as Error).message });
    }
  }

  @Post('calc/weight/reset')
  @Roles('veterinarian', 'manager')
  @Perm('calc.edit')
  async resetParams(@CurrentAdmin() a: AdminPrincipal, @Body() b: { reason?: string }, @ClientIp() ip: string) {
    if (!b.reason || b.reason.trim().length < 5) throw new BadRequestException({ code: 'reason.required', message: 'Укажите причину (не короче 5 символов)' });
    const { before, after } = await this.params.reset();
    await this.audit.admin(a, 'calc.weight_reset', 'calc', 'weight', { before, after }, b.reason, ip);
    return { ok: true, params: after };
  }

  /** Разбор веса питомца для web-админки: что показывать рядом с весами — вердикт (ожирение / недобор и т.д.) и формулу с числами */
  @Get('pets/:id/weight-analysis')
  @Roles('manager', 'support', 'veterinarian', 'analyst')
  @Perm('pets.read')
  async analysis(@Param('id', UUID) id: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id }, include: { breed: true } });
    const params = await this.params.get();
    const ageM = calc.ageMonths(pet.birthDate);
    const adult = this.pets.adultWeight(pet.breed, pet.sex, pet.expectedAdultWeightKg == null ? null : Number(pet.expectedAdultWeightKg));
    const norm = await this.pets.normP50(pet, ageM);
    const w = pet.currentWeightKg == null ? null : Number(pet.currentWeightKg);
    const f = buildWeightFormula({ params, sex: pet.sex, isMixed: pet.breed.isMixed, adultKg: adult, ageM, sizeClass: pet.sizeClass as calc.SizeClass, normSource: norm.source, p50: norm.p50, weightKg: w });
    const history = await this.prisma.petWeightLog.findMany({ where: { petId: id }, orderBy: { measuredAt: 'desc' }, take: 30 });
    return {
      petId: id, name: pet.name, ageMonths: ageM, sizeClass: pet.sizeClass, currentWeightKg: w,
      expectedWeightKg: Math.round(norm.p50 * 100) / 100, normSource: norm.source,
      corridor: f.corridor, verdict: f.verdict, formula: f.steps,
      history: history.map((h) => ({ id: h.id, measuredAt: h.measuredAt, weightKg: Number(h.weightKg), note: h.note })),
      canEditParams: 'PUT /admin/calc/weight',
    };
  }
}
