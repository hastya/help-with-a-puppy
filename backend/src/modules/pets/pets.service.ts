import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Breed, Pet, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import * as calc from '../../domain/pet-calc';
import { corridorWith, growthP50With, weightZoneWith } from '../../domain/weight-params'; // v0.2.0 ДОБАВЛЕНО
import { SignedUrlService } from '../storage/signed-url.service'; // v0.2.0 ДОБАВЛЕНО
import { WeightParamsService } from './weight-params.service'; // v0.2.0 ДОБАВЛЕНО

export interface PetInput {
  name: string;
  breedId: string;
  birthDate: string;
  birthDateApprox?: boolean;
  sex: 'male' | 'female';
  isNeutered?: boolean;
  neuteredAt?: string | null;
  currentWeightKg: number;
  expectedAdultWeightKg?: number | null;
  activityLevel?: calc.Activity;
  housingType?: string | null;
  regionCode?: string | null;
  chipNumber?: string | null;
  color?: string | null;
  vaccinationHistoryKnown?: boolean;
  /** Щенок уже привит по графику до регистрации → прошедшие события помечаются «выполнено» */
  pastVaccinationsDone?: boolean;
}

const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : Number(d));

/**
 * Бизнес-логика карточки питомца (ТЗ §2.4): создание, вычисляемые статус и класс,
 * генерация графика прививок и плана дрессировки, нормы веса.
 *
 * Проверка владения выполняется на уровне сервиса (ТЗ §4.1) — метод assertAccess()
 * обязателен в каждом методе, принимающем petId от клиента (защита от IDOR).
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этапы 2.4, 2.7 и 2.9):
 *  - ДОБАВЛЕНО (2.4): зависимость WeightParamsService (конструктор). Нормы веса (normP50) и статус веса (get) считаются по параметрам из БД,
 *    которые администратор редактирует в админке (раздел «Расчёт веса»). Значения по умолчанию совпадают с прежними константами pet-calc.ts.
 *  - ИЗМЕНЕНО (2.4): rebuildTrainingPlan() — у питомца может не быть владельца (Pet.owner необязателен): тогда опыт «none» и пустые цели.
 *  - ДОБАВЛЕНО (2.7): зависимость SignedUrlService. view() заменяет avatarUrl (в БД лежит ключ файла) на подписанную ссылку, которую
 *    приложение и web могут сразу использовать в <img>/Image. Ссылка стабильна в течение часа (удобно для кэша изображений).
 *    view() используется и в админке (список и карточка питомца) — там аватар тоже приходит ссылкой.
 *  - ИЗМЕНЕНО (2.9): training() не учитывает отменённые занятия (status = cancelled) в суммарном времени и счётчике.
 *  - ИЗМЕНЕНО (2.9): logTrainingSession() проверяет навык: он должен быть опубликован или быть своим навыком пользователя (Skill.createdByUserId).
 *  - ИЗМЕНЕНО (2.9): rebuildTrainingPlan() переносит в новый план свои навыки пользователя (Skill.isCustom), добавленные в прежний активный план.
 *  - Остальное без изменений.
 */
@Injectable()
export class PetsService {
  constructor(private prisma: PrismaService, private weightParams: WeightParamsService, private urls: SignedUrlService) {}

  // ------------------------------------------------------------ доступ ----

  async assertAccess(userId: string, petId: string, write = false) {
    const pet = await this.prisma.pet.findFirst({ where: { id: petId, deletedAt: null }, include: { members: { where: { userId, status: 'active' } } } });
    if (!pet) throw new NotFoundException({ code: 'pet.not_found', message: 'Питомец не найден' });
    const isOwner = pet.ownerUserId === userId;
    const member = pet.members[0];
    if (!isOwner && !member) throw new ForbiddenException({ code: 'pet.forbidden', message: 'Нет доступа к питомцу' });
    if (write && !isOwner && member?.role === 'caretaker') {
      // caretaker может писать в журналы (вес, прививки, лекарства), но не менять карточку — проверяется в update()
    }
    return { pet, role: isOwner ? 'owner' : member!.role };
  }

  // ------------------------------------------------------------ расчёты ----

  /** Ожидаемый взрослый вес: для метиса — введённое значение, иначе медиана породы по полу */
  adultWeight(breed: Breed, sex: 'male' | 'female', expected?: number | null): number {
    if (breed.isMixed || !breed.adultWeightMaleMedian) {
      if (!expected) throw new BadRequestException({ code: 'pet.expected_weight_required', message: 'Для метиса укажите ожидаемый взрослый вес' });
      return expected;
    }
    return Number(sex === 'male' ? breed.adultWeightMaleMedian : breed.adultWeightFemaleMedian ?? breed.adultWeightMaleMedian);
  }

  async derive(breed: Breed, sex: 'male' | 'female', birthDate: Date, expected?: number | null) {
    const adult = this.adultWeight(breed, sex, expected);
    const sizeClass = breed.isMixed ? calc.sizeClassByWeight(adult) : (breed.sizeClass as calc.SizeClass);
    const rules = await this.stageRules();
    const ageM = calc.ageMonths(birthDate);
    return { adult, sizeClass, ageM, lifeStage: calc.lifeStage(ageM, sizeClass, rules) };
  }

  async stageRules() {
    const rows = await this.prisma.lifeStageRule.findMany();
    const r = { ...calc.DEFAULT_STAGE_RULES };
    rows.forEach((x) => (r[x.sizeClass as calc.SizeClass] = { puppyUntilM: x.puppyUntilM, seniorFromM: x.seniorFromM }));
    return r;
  }

  /** Нормативный p50 для возраста: из BreedNorm (если загружены ветеринаром) или ориентировочная кривая роста */
  async normP50(pet: Pet & { breed: Breed }, ageM: number) {
    const norm = await this.prisma.breedNorm.findUnique({ where: { breedId_sex_ageMonths: { breedId: pet.breedId, sex: pet.sex, ageMonths: Math.min(ageM, 36) } } });
    if (norm) return { p3: Number(norm.p3), p25: Number(norm.p25), p50: Number(norm.p50), p75: Number(norm.p75), p97: Number(norm.p97), source: 'breed_norms' };
    const adult = this.adultWeight(pet.breed, pet.sex, num(pet.expectedAdultWeightKg));
    // v0.2.0 ИЗМЕНЕНО: кривая роста и коридор берутся из редактируемых параметров (было: calc.normCorridor(calc.growthP50(...)))
    const params = await this.weightParams.get();
    return { ...corridorWith(params.corridor, growthP50With(params, adult, ageM, pet.sizeClass as calc.SizeClass)), source: 'growth_curve_seed' };
  }

  // ------------------------------------------------------------ CRUD ----

  async list(userId: string, includeArchived = false) {
    const pets = await this.prisma.pet.findMany({
      where: { deletedAt: null, ...(includeArchived ? {} : { archivedAt: null }), OR: [{ ownerUserId: userId }, { members: { some: { userId, status: 'active' } } }] },
      include: { breed: { select: { id: true, nameRu: true, nameEn: true, sizeClass: true, isMixed: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return pets.map((p) => this.view(p));
  }

  view(p: any) {
    return {
      ...p,
      // v0.2.0 ИЗМЕНЕНО: в БД лежит ключ файла — клиенту отдаём подписанную ссылку (null, если аватара нет)
      avatarUrl: this.urls.signStable(p.avatarUrl),
      currentWeightKg: num(p.currentWeightKg),
      expectedAdultWeightKg: num(p.expectedAdultWeightKg),
      ageMonths: calc.ageMonths(p.birthDate),
      birthDate: p.birthDate.toISOString().slice(0, 10),
      neuteredAt: p.neuteredAt?.toISOString().slice(0, 10) ?? null,
    };
  }

  async get(userId: string, petId: string) {
    const { role } = await this.assertAccess(userId, petId);
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: { include: { healthRisks: true } } } });
    const ageM = calc.ageMonths(pet.birthDate);
    const norm = await this.normP50(pet, ageM);
    const w = num(pet.currentWeightKg);
    // v0.2.0 ИЗМЕНЕНО: пороги зон берутся из редактируемых параметров (формат ответа тот же: deviationPct, zone, color)
    const params = await this.weightParams.get();
    return { ...this.view(pet), role, norm, weightStatus: w ? weightZoneWith(params.zones, w, norm.p50) : null };
  }

  async create(userId: string, dto: PetInput) {
    this.validate(dto);
    const breed = await this.prisma.breed.findUnique({ where: { id: dto.breedId } });
    if (!breed) throw new BadRequestException({ code: 'pet.breed_not_found', message: 'Порода не найдена' });
    const birth = new Date(dto.birthDate);
    const d = await this.derive(breed, dto.sex, birth, dto.expectedAdultWeightKg);
    const count = await this.prisma.pet.count({ where: { ownerUserId: userId, deletedAt: null } });
    if (count >= 100) throw new BadRequestException({ code: 'quota.pets', message: 'Достигнут лимит питомцев (100)' });

    const pet = await this.prisma.pet.create({
      data: {
        ownerUserId: userId, name: dto.name.trim(), breedId: breed.id, isMixed: breed.isMixed, expectedAdultWeightKg: dto.expectedAdultWeightKg ?? null,
        birthDate: birth, birthDateApprox: !!dto.birthDateApprox, sex: dto.sex, isNeutered: !!dto.isNeutered, neuteredAt: dto.neuteredAt ? new Date(dto.neuteredAt) : null,
        currentWeightKg: dto.currentWeightKg, activityLevel: dto.activityLevel ?? 'normal', housingType: dto.housingType, regionCode: dto.regionCode,
        chipNumber: dto.chipNumber, color: dto.color, lifeStage: d.lifeStage, sizeClass: d.sizeClass, sortOrder: count,
        members: { create: { userId, role: 'owner' } },
        weightLogs: { create: { measuredAt: new Date(), weightKg: dto.currentWeightKg, recordedByUserId: userId } },
        stageHistory: { create: { toStage: d.lifeStage, reason: 'created' } },
      },
    });
    await this.generateVaccinations(pet.id, birth, dto.vaccinationHistoryKnown ?? d.lifeStage === 'puppy', !!dto.pastVaccinationsDone);
    await this.rebuildTrainingPlan(pet.id);
    await this.prisma.userSettings.upsert({ where: { userId }, create: { userId, activePetId: pet.id }, update: { activePetId: pet.id } });
    return this.get(userId, pet.id);
  }

  validate(dto: Partial<PetInput>) {
    if (dto.name !== undefined && (dto.name.trim().length < 1 || dto.name.trim().length > 40)) throw new BadRequestException({ code: 'pet.name', message: 'Кличка: от 1 до 40 символов' });
    if (dto.birthDate) {
      const b = new Date(dto.birthDate);
      if (isNaN(b.getTime()) || b > new Date() || b < new Date(Date.now() - 25 * 365.25 * 86_400_000)) throw new BadRequestException({ code: 'pet.birth_date', message: 'Дата рождения: не позже сегодня и не раньше 25 лет назад' });
      if (dto.neuteredAt && new Date(dto.neuteredAt) < b) throw new BadRequestException({ code: 'pet.neutered_at', message: 'Дата стерилизации не может быть раньше даты рождения' });
    }
    if (dto.currentWeightKg !== undefined && (dto.currentWeightKg < 0.2 || dto.currentWeightKg > 120)) throw new BadRequestException({ code: 'pet.weight', message: 'Вес: от 0.2 до 120 кг' });
    if (dto.expectedAdultWeightKg != null && (dto.expectedAdultWeightKg < 0.5 || dto.expectedAdultWeightKg > 120)) throw new BadRequestException({ code: 'pet.expected_weight', message: 'Ожидаемый вес: от 0.5 до 120 кг' });
    if (dto.chipNumber && !/^\d{15}$/.test(dto.chipNumber)) throw new BadRequestException({ code: 'pet.chip', message: 'Номер чипа — 15 цифр (ISO 11784/11785)' });
  }

  /**
   * Обновление карточки. Смена ДР/породы/веса → пересчёт статуса; смена статуса →
   * запись в историю и пересборка плана дрессировки (ТЗ §2.4.2). Используется и админкой.
   */
  async update(petId: string, dto: Partial<PetInput>, actorUserId?: string, role = 'owner') {
    this.validate(dto);
    if (role === 'caretaker' && (dto.breedId || dto.birthDate || dto.sex)) throw new ForbiddenException({ code: 'pet.role', message: 'Помощник не может менять породу, дату рождения и пол' });
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: true } });
    const breed = dto.breedId ? await this.prisma.breed.findUniqueOrThrow({ where: { id: dto.breedId } }) : pet.breed;
    const birth = dto.birthDate ? new Date(dto.birthDate) : pet.birthDate;
    const sex = dto.sex ?? pet.sex;
    const expected = dto.expectedAdultWeightKg !== undefined ? dto.expectedAdultWeightKg : num(pet.expectedAdultWeightKg);
    const d = await this.derive(breed, sex, birth, expected);
    const data: Prisma.PetUpdateInput = {
      name: dto.name?.trim(), breed: dto.breedId ? { connect: { id: dto.breedId } } : undefined, isMixed: breed.isMixed, expectedAdultWeightKg: expected,
      birthDate: birth, birthDateApprox: dto.birthDateApprox, sex, isNeutered: dto.isNeutered, neuteredAt: dto.neuteredAt === undefined ? undefined : dto.neuteredAt ? new Date(dto.neuteredAt) : null,
      currentWeightKg: dto.currentWeightKg, activityLevel: dto.activityLevel, housingType: dto.housingType, regionCode: dto.regionCode, chipNumber: dto.chipNumber, color: dto.color,
      lifeStage: d.lifeStage, sizeClass: d.sizeClass,
    };
    await this.prisma.pet.update({ where: { id: petId }, data });
    if (dto.currentWeightKg && dto.currentWeightKg !== num(pet.currentWeightKg)) {
      await this.prisma.petWeightLog.create({ data: { petId, measuredAt: new Date(), weightKg: dto.currentWeightKg, recordedByUserId: actorUserId } });
    }
    if (d.lifeStage !== pet.lifeStage || dto.breedId) {
      await this.prisma.petStageHistory.create({ data: { petId, fromStage: pet.lifeStage, toStage: d.lifeStage, reason: dto.breedId ? 'breed_changed' : 'recalculated' } });
      await this.rebuildTrainingPlan(petId);
    }
    return this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: true } }).then((p) => this.view(p));
  }

  async archive(petId: string, archived: boolean) {
    return this.prisma.pet.update({ where: { id: petId }, data: { archivedAt: archived ? new Date() : null } });
  }

  /** Soft-delete: hard-delete через 30 дней выполняет cron (см. jobs.service.ts) */
  async softDelete(petId: string) {
    return this.prisma.pet.update({ where: { id: petId }, data: { deletedAt: new Date(), archivedAt: new Date() } });
  }

  /** Ежедневный пересчёт статусов (ТЗ: cron 00:15). Возвращает число изменённых питомцев. */
  async recalcAllStages() {
    const rules = await this.stageRules();
    const pets = await this.prisma.pet.findMany({ where: { deletedAt: null }, select: { id: true, birthDate: true, sizeClass: true, lifeStage: true } });
    let changed = 0;
    for (const p of pets) {
      const st = calc.lifeStage(calc.ageMonths(p.birthDate), p.sizeClass as calc.SizeClass, rules);
      if (st !== p.lifeStage) {
        changed++;
        await this.prisma.pet.update({ where: { id: p.id }, data: { lifeStage: st } });
        await this.prisma.petStageHistory.create({ data: { petId: p.id, fromStage: p.lifeStage, toStage: st, reason: 'daily_cron' } });
        await this.rebuildTrainingPlan(p.id);
      }
    }
    return changed;
  }

  // ------------------------------------------------------------ прививки ----

  async generateVaccinations(petId: string, birth: Date, historyKnown: boolean, pastDone = false) {
    const types = await this.prisma.vaccineType.findMany();
    const byCode = new Map(types.map((t) => [t.code, t.id]));
    const today = new Date();
    const plan = calc.vaccinationPlan(birth, today, historyKnown);
    await this.prisma.petVaccination.createMany({
      data: plan.map((e) => ({
        petId, title: e.title, doseNumber: e.doseNumber, vaccineTypeId: byCode.get(e.code) ?? null, plannedDate: e.date,
        // Прошедшие события: «выполнено», если владелец подтвердил прививки по графику, иначе — просрочено
        status: calc.eventStatus(e.date, pastDone && e.date < today, today), performedDate: pastDone && e.date < today ? e.date : null, source: 'protocol',
      })),
    });
  }

  // ------------------------------------------------------------ дрессировка ----

  /** Пересборка плана без сброса прогресса: освоенные навыки исключаются, прогресс в PetSkillProgress сохраняется */
  async rebuildTrainingPlan(petId: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: true, owner: true } });
    const skills = await this.prisma.skill.findMany({ where: { isPublished: true } });
    const learned = await this.prisma.petSkillProgress.findMany({ where: { petId, status: { in: ['learned', 'mastered'] } } });
    const ageM = calc.ageMonths(pet.birthDate);
    // v0.2.0 ИЗМЕНЕНО: у питомца может не быть владельца (приют) — тогда опыт «none» и пустые цели
    const experience = pet.owner?.experienceLevel ?? 'none';
    const goals = pet.owner?.goals ?? [];
    const plan = calc.buildTrainingPlan({
      ageM, stage: pet.lifeStage as calc.LifeStage, experience, goals,
      energyLevel: pet.breed.energyLevel, trainability: pet.breed.trainability, skills, learnedSkillIds: learned.map((l) => l.skillId),
    });
    // v0.2.0 ДОБАВЛЕНО (2.9): свои навыки пользователя из прежнего активного плана переносятся в новый
    const prevPlan = await this.prisma.trainingPlan.findFirst({
      where: { petId, status: 'active' }, orderBy: { createdAt: 'desc' },
      include: { items: { where: { skill: { isCustom: true } } } },
    });
    await this.prisma.trainingPlan.updateMany({ where: { petId, status: 'active' }, data: { status: 'replaced' } });
    const start = new Date();
    const created = await this.prisma.trainingPlan.create({
      data: {
        petId, goals, startDate: start, endDate: new Date(start.getTime() + plan.weeks * 7 * 86_400_000), dailyMinutes: plan.dailyMinutes,
        snapshotInputs: { ageM, stage: pet.lifeStage, experience, breed: pet.breed.slug },
        items: { create: plan.items },
      },
    });
    if (prevPlan?.items.length) {
      await this.prisma.trainingPlanItem.createMany({
        data: prevPlan.items.map((i) => ({ planId: created.id, skillId: i.skillId, weekNumber: i.weekNumber, orderIndex: 1000 + i.orderIndex, targetReps: i.targetReps })),
      });
    }
    return created;
  }

  async training(petId: string) {
    const plan = await this.prisma.trainingPlan.findFirst({
      where: { petId, status: 'active' }, orderBy: { createdAt: 'desc' },
      include: { items: { include: { skill: true }, orderBy: [{ weekNumber: 'asc' }, { orderIndex: 'asc' }] } },
    });
    const progress = await this.prisma.petSkillProgress.findMany({ where: { petId } });
    const pmap = new Map(progress.map((p) => [p.skillId, p]));
    // v0.2.0 ИЗМЕНЕНО (2.9): отменённые занятия не входят в суммарное время и счётчик
    const sessions = await this.prisma.trainingSession.aggregate({ where: { petId, status: { not: 'cancelled' } }, _sum: { durationMin: true }, _count: true });
    const recommendations = await this.prisma.trainingRecommendation.findMany({ where: { petId, isActive: true }, orderBy: { createdAt: 'desc' } });
    const items = (plan?.items ?? []).map((i) => ({ ...i, progress: pmap.get(i.skillId) ?? { status: 'not_started', successCount: 0, sessionsCount: 0 } }));
    const done = items.filter((i) => ['learned', 'mastered'].includes(i.progress.status)).length;
    return { plan: plan ? { ...plan, items } : null, progressPct: items.length ? Math.round((done / items.length) * 100) : 0, totalMinutes: sessions._sum.durationMin ?? 0, sessionsCount: sessions._count, recommendations };
  }

  async logTrainingSession(petId: string, userId: string, dto: { skillId?: string; durationMin: number; successLevel?: number; mood?: string; locationTag?: string; note?: string; clientUuid?: string }) {
    if (dto.clientUuid) {
      const ex = await this.prisma.trainingSession.findUnique({ where: { clientUuid: dto.clientUuid } });
      if (ex) return ex; // идемпотентность offline-очереди
    }
    if (dto.skillId) {
      // v0.2.0 ДОБАВЛЕНО (2.9): навык — опубликованный или свой
      const sk = await this.prisma.skill.findFirst({ where: { id: dto.skillId, OR: [{ isPublished: true }, { createdByUserId: userId }] } });
      if (!sk) throw new BadRequestException({ code: 'training.skill', message: 'Навык не найден' });
    }
    const s = await this.prisma.trainingSession.create({ data: { petId, skillId: dto.skillId, durationMin: dto.durationMin, successLevel: dto.successLevel ?? 3, mood: dto.mood, locationTag: dto.locationTag, note: dto.note, clientUuid: dto.clientUuid } });
    if (dto.skillId) {
      const prev = await this.prisma.petSkillProgress.findUnique({ where: { petId_skillId: { petId, skillId: dto.skillId } } });
      const success = (dto.successLevel ?? 3) >= 4;
      const successCount = (prev?.successCount ?? 0) + (success ? 1 : 0);
      const locations = Array.from(new Set([...(prev?.locations ?? []), ...(success && dto.locationTag ? [dto.locationTag] : [])]));
      // Любая сессия переводит навык минимум в in_progress; learned/mastered — по критериям skillStatus()
      const finalStatus = successCount === 0 ? 'in_progress' : calc.skillStatus(successCount, locations.length);
      await this.prisma.petSkillProgress.upsert({
        where: { petId_skillId: { petId, skillId: dto.skillId } },
        create: { petId, skillId: dto.skillId, status: finalStatus, successCount, sessionsCount: 1, locations, lastPracticeAt: new Date(), learnedAt: finalStatus === 'learned' ? new Date() : null },
        update: {
          status: finalStatus, successCount, sessionsCount: { increment: 1 }, locations, lastPracticeAt: new Date(),
          learnedAt: finalStatus === 'learned' && !prev?.learnedAt ? new Date() : undefined, masteredAt: finalStatus === 'mastered' && !prev?.masteredAt ? new Date() : undefined,
        },
      });
    }
    await this.prisma.activityLog.create({ data: { petId, type: 'training', durationMin: dto.durationMin } });
    return s;
  }

  // ------------------------------------------------------------ питание ----

  async nutritionCalc(petId: string, dto: { foodProductId?: string; kcalPer100g?: number; goal?: 'maintain' | 'lose' | 'gain'; save?: boolean }) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: true } });
    const w = num(pet.currentWeightKg);
    if (!w) throw new BadRequestException({ code: 'nutrition.no_weight', message: 'Укажите текущий вес питомца' });
    const ageM = calc.ageMonths(pet.birthDate);
    const ideal = this.adultWeight(pet.breed, pet.sex, num(pet.expectedAdultWeightKg));
    const r = calc.mer({ weightKg: w, ageM, stage: pet.lifeStage as calc.LifeStage, isNeutered: pet.isNeutered, activity: pet.activityLevel as calc.Activity, goal: dto.goal, idealWeightKg: ideal });
    let kcal = dto.kcalPer100g;
    let food = null;
    if (dto.foodProductId) {
      food = await this.prisma.foodProduct.findUniqueOrThrow({ where: { id: dto.foodProductId } });
      kcal = Number(food.kcalPer100g);
    }
    const meals = calc.mealsPerDay(ageM, pet.lifeStage as calc.LifeStage, pet.sizeClass as calc.SizeClass);
    const daily = kcal ? calc.portionGrams(r.mer, kcal) : null;
    const result = {
      rerKcal: r.rer, merKcal: r.mer, coefficient: r.k, coefficientReason: r.reason, activityLevel: pet.activityLevel, needsVetConsult: r.needsVetConsult,
      mealsPerDay: meals, dailyGrams: daily, gramsPerMeal: daily ? calc.round(daily / meals, 5) : null, kcalPer100g: kcal ?? null, food,
      disclaimer: 'Расчёт ориентировочный. Рацион и изменения веса согласуйте с ветеринарным врачом.',
    };
    if (dto.save && daily && !r.needsVetConsult) {
      await this.prisma.nutritionPlan.updateMany({ where: { petId, isActive: true }, data: { isActive: false } });
      await this.prisma.nutritionPlan.create({
        data: { petId, foodProductId: food?.id, customKcalPer100g: food ? null : kcal, rerKcal: r.rer, merKcal: r.mer, coefficient: r.k, coefficientReason: r.reason, dailyGrams: daily, mealsPerDay: meals, gramsPerMeal: result.gramsPerMeal!, goal: dto.goal ?? 'maintain' },
      });
    }
    return result;
  }

  // ------------------------------------------------------------ лекарства ----

  /** Планирование приёмов на 14 дней вперёд (как локальный контур уведомлений в ТЗ §2.11.3) */
  async scheduleAdministrations(courseId: string) {
    const c = await this.prisma.medCourse.findUniqueOrThrow({ where: { id: courseId } });
    if (c.isPrn || c.status !== 'active') return;
    const now = new Date();
    const from = c.startDate > now ? c.startDate : now;
    const until = new Date(Math.min(from.getTime() + 14 * 86_400_000, c.endDate ? c.endDate.getTime() + 86_400_000 : Infinity));
    const rows: Prisma.MedAdministrationCreateManyInput[] = [];
    for (let d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())); d < until; d = new Date(d.getTime() + 86_400_000)) {
      for (const t of c.timesLocal) {
        const [hh, mm] = t.split(':').map(Number);
        // Время хранится в UTC; часовой пояс пользователя (по умолчанию Екатеринбург, UTC+5) — TODO: брать из профиля
        const at = new Date(d.getTime() + ((hh - 5) * 60 + mm) * 60_000);
        if (at > now) rows.push({ courseId, petId: c.petId, scheduledAt: at });
      }
    }
    await this.prisma.medAdministration.createMany({ data: rows, skipDuplicates: true });
  }

  /** Adherence = done / (done + missed) × 100% */
  async adherence(petId: string, since?: Date) {
    const where = { petId, ...(since ? { scheduledAt: { gte: since } } : {}) };
    const [done, missed] = await Promise.all([
      this.prisma.medAdministration.count({ where: { ...where, status: 'done' } }),
      this.prisma.medAdministration.count({ where: { ...where, status: { in: ['missed', 'skipped'] } } }),
    ]);
    return { done, missed, pct: done + missed ? Math.round((done / (done + missed)) * 100) : null };
  }
}
