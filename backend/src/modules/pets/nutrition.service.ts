import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PetsService } from './pets.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 2.10, «Питание»):
 *  - Ручной план питания из нескольких пунктов (NutritionPlanItem): корм, каша, мясо, витамины, лакомства. Тип питания (NutritionPlan.dietType): сухой, влажный, натуральное, смешанное.
 *    Сохранение (PUT) создаёт НОВУЮ версию плана (manualOverride = true, createdBy = 'user') и делает прежний план неактивным — история сохраняется.
 *    Показатели RER/MER и коэффициент берутся из расчёта PetsService.nutritionCalc (по весу, возрасту, активности питомца); калорийность рациона считается по пунктам
 *    и сравнивается с нормой: отклонение больше 15% и лакомства больше 10% суточной нормы дают предупреждения (это ориентир, не диагноз; рацион согласуется с ветеринаром).
 *  - Отмена кормления: FeedingLog.cancelledAt; запись активности (для heatmap) удаляется. Отменённые кормления не считаются в «Сегодня» и отчётах.
 *  - Значения списков (тип питания, вид пункта) берутся из справочника DictionaryItem (группы diet_type и food_kind, правятся в админке);
 *    если в БД группа пуста, действуют запасные значения из констант ниже.
 *  - Принятые допущения (в правках не уточнены): вид пункта — food/porridge/meat/vitamins/treats; типы питания — kibble/wet/natural/mixed; до 20 пунктов в плане.
 */
export const NUTRITION_LIMITS = { maxItems: 20, maxGramsPerDay: 5000, maxKcalPer100g: 1000, maxTreatsKcal: 2000 };
const DEFAULT_DIET_TYPES: Record<string, string> = { kibble: 'Сухой корм', wet: 'Влажный корм', natural: 'Натуральное питание', mixed: 'Смешанное питание' };
const DEFAULT_ITEM_KINDS: Record<string, string> = { food: 'Корм', porridge: 'Каша', meat: 'Мясо', vitamins: 'Витамины', treats: 'Лакомства' };

export interface PlanItemInput {
  kind?: string;
  name?: string;
  foodProductId?: string | null;
  gramsPerDay?: number | null;
  kcalPer100g?: number | null;
  timesPerDay?: number;
  note?: string | null;
}
export interface PlanInput {
  dietType?: string;
  goal?: 'maintain' | 'lose' | 'gain';
  mealsPerDay?: number;
  treatsKcalPerDay?: number | null;
  note?: string | null;
  items?: PlanItemInput[];
}

@Injectable()
export class NutritionService {
  constructor(private prisma: PrismaService, private pets: PetsService) {}

  private err(code: string, message: string) {
    return new BadRequestException({ code, message });
  }

  private num(v: unknown, min: number, max: number, code: string, label: string): number | null {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw this.err(code, `${label}: от ${min} до ${max}`);
    return Math.round(n * 100) / 100;
  }

  private int(v: unknown, min: number, max: number, code: string, label: string): number | null {
    const n = this.num(v, min, max, code, label);
    return n === null ? null : Math.round(n);
  }

  // ---------------------------------------------------------------- справочники

  private async dict(group: string, fallback: Record<string, string>) {
    const rows = await this.prisma.dictionaryItem.findMany({ where: { group, isActive: true }, orderBy: [{ sortOrder: 'asc' }, { nameRu: 'asc' }] });
    return rows.length ? rows.map((r) => ({ code: r.code, nameRu: r.nameRu })) : Object.entries(fallback).map(([code, nameRu]) => ({ code, nameRu }));
  }

  async dictionaries() {
    const [dietTypes, itemKinds] = await Promise.all([this.dict('diet_type', DEFAULT_DIET_TYPES), this.dict('food_kind', DEFAULT_ITEM_KINDS)]);
    return { dietTypes, itemKinds };
  }

  // ---------------------------------------------------------------- план

  private itemView(i: { id: string; kind: string; name: string; foodProductId: string | null; gramsPerDay: number | null; kcalPer100g: any; timesPerDay: number; note: string | null; sortOrder: number }) {
    return { id: i.id, kind: i.kind, name: i.name, foodProductId: i.foodProductId, gramsPerDay: i.gramsPerDay, kcalPer100g: i.kcalPer100g == null ? null : Number(i.kcalPer100g), timesPerDay: i.timesPerDay, note: i.note, sortOrder: i.sortOrder };
  }

  private summary(items: { kind: string; gramsPerDay: number | null; kcalPer100g: number | null }[], treatsKcal: number | null, mer: number | null) {
    let kcal = 0;
    let grams = 0;
    let unknown = 0;
    for (const it of items) {
      const g = it.gramsPerDay ?? 0;
      grams += g;
      if (it.kcalPer100g != null) kcal += (g * it.kcalPer100g) / 100;
      else if (g > 0 && it.kind !== 'vitamins') unknown++;
    }
    const kcalFromItems = Math.round(kcal);
    const kcalTotal = kcalFromItems + (treatsKcal ?? 0);
    const warnings: { code: string; text: string }[] = [];
    let deviationPct: number | null = null;
    if (mer && unknown === 0 && kcalTotal > 0) {
      deviationPct = Math.round(((kcalTotal - mer) / mer) * 100);
      if (Math.abs(deviationPct) > 15) warnings.push({ code: 'N01', text: `Калорийность рациона ${kcalTotal} ккал отличается от расчётной нормы ${mer} ккал на ${deviationPct}%. Согласуйте рацион с ветеринарным врачом.` });
    }
    if (unknown > 0) warnings.push({ code: 'N03', text: `У ${unknown} пунктов не указана калорийность — суммарные калории рациона неполные.` });
    if (mer && (treatsKcal ?? 0) > mer * 0.1) warnings.push({ code: 'N02', text: 'Лакомства превышают 10% суточной калорийности.' });
    return { kcalFromItems, kcalTotal, gramsTotal: grams, merKcal: mer, deviationPct, warnings };
  }

  async planView(petId: string) {
    const plan = await this.prisma.nutritionPlan.findFirst({ where: { petId, isActive: true }, include: { foodProduct: true } });
    if (!plan) return { plan: null };
    const rows = await this.prisma.nutritionPlanItem.findMany({ where: { planId: plan.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    const items = rows.map((r) => this.itemView(r));
    let calc: Awaited<ReturnType<PetsService['nutritionCalc']>> | null = null;
    try {
      calc = await this.pets.nutritionCalc(petId, { goal: plan.goal as 'maintain' | 'lose' | 'gain' });
    } catch {
      calc = null; // нет веса или ожидаемого веса метиса — расчёт недоступен
    }
    return {
      plan: { ...plan, coefficient: Number(plan.coefficient), customKcalPer100g: plan.customKcalPer100g == null ? null : Number(plan.customKcalPer100g), items },
      summary: this.summary(items, plan.treatsKcalPerDay, calc?.merKcal ?? plan.merKcal),
      calc: calc ? { rerKcal: calc.rerKcal, merKcal: calc.merKcal, coefficient: calc.coefficient, coefficientReason: calc.coefficientReason, needsVetConsult: calc.needsVetConsult, disclaimer: calc.disclaimer } : null,
    };
  }

  private async cleanItems(raw: PlanItemInput[] | undefined, kinds: string[]) {
    const L = NUTRITION_LIMITS;
    const list = Array.isArray(raw) ? raw : [];
    if (list.length < 1 || list.length > L.maxItems) throw this.err('nutrition.items', `В плане должно быть от 1 до ${L.maxItems} пунктов`);
    const out: { kind: string; name: string; foodProductId: string | null; gramsPerDay: number | null; kcalPer100g: number | null; timesPerDay: number; note: string | null }[] = [];
    for (const it of list) {
      const kind = String(it.kind ?? '').trim();
      if (!kinds.includes(kind)) throw this.err('nutrition.item_kind', `Вид пункта: ${kinds.join(', ')}`);
      let name = String(it.name ?? '').trim();
      let kcal = this.num(it.kcalPer100g, 0, L.maxKcalPer100g, 'nutrition.item_kcal', 'Калорийность на 100 г');
      let productId: string | null = null;
      if (it.foodProductId) {
        const p = await this.prisma.foodProduct.findUnique({ where: { id: it.foodProductId } });
        if (!p) throw this.err('nutrition.product_not_found', 'Корм не найден в каталоге');
        productId = p.id;
        if (!name) name = `${p.brand} ${p.name}`;
        if (kcal === null) kcal = Number(p.kcalPer100g);
      }
      if (name.length < 1 || name.length > 80) throw this.err('nutrition.item_name', 'Название пункта: от 1 до 80 символов');
      out.push({
        kind, name, foodProductId: productId, kcalPer100g: kcal,
        gramsPerDay: this.int(it.gramsPerDay, 0, L.maxGramsPerDay, 'nutrition.item_grams', 'Граммов в день'),
        timesPerDay: this.int(it.timesPerDay, 1, 10, 'nutrition.item_times', 'Раз в день') ?? 1,
        note: it.note ? String(it.note).trim().slice(0, 300) || null : null,
      });
    }
    return out;
  }

  /** Сохранение ручного плана: новая версия, прежний активный план становится неактивным */
  async savePlan(petId: string, dto: PlanInput) {
    const L = NUTRITION_LIMITS;
    const [dietTypes, itemKinds] = await Promise.all([this.dict('diet_type', DEFAULT_DIET_TYPES), this.dict('food_kind', DEFAULT_ITEM_KINDS)]);
    const dietType = String(dto.dietType ?? 'kibble');
    if (!dietTypes.some((d) => d.code === dietType)) throw this.err('nutrition.diet_type', `Тип питания: ${dietTypes.map((d) => d.code).join(', ')}`);
    const goal = dto.goal ?? 'maintain';
    if (!['maintain', 'lose', 'gain'].includes(goal)) throw this.err('nutrition.goal', 'Цель: maintain, lose или gain');
    const items = await this.cleanItems(dto.items, itemKinds.map((k) => k.code));
    const treats = this.int(dto.treatsKcalPerDay, 0, L.maxTreatsKcal, 'nutrition.treats', 'Лакомства, ккал в день');
    const calc = await this.pets.nutritionCalc(petId, { goal });
    const meals = this.int(dto.mealsPerDay, 1, 8, 'nutrition.meals', 'Кормлений в день') ?? calc.mealsPerDay;
    const dailyGrams = items.reduce((s, i) => s + (i.gramsPerDay ?? 0), 0);
    const mainFood = items.find((i) => i.kind === 'food' && i.foodProductId);
    await this.prisma.$transaction(async (tx) => {
      await tx.nutritionPlan.updateMany({ where: { petId, isActive: true }, data: { isActive: false } });
      const plan = await tx.nutritionPlan.create({
        data: {
          petId, foodProductId: mainFood?.foodProductId ?? null, rerKcal: calc.rerKcal, merKcal: calc.merKcal, coefficient: calc.coefficient, coefficientReason: calc.coefficientReason,
          dailyGrams, mealsPerDay: meals, gramsPerMeal: Math.round(dailyGrams / meals), goal, needsVetConsult: calc.needsVetConsult, isActive: true,
          dietType, treatsKcalPerDay: treats, createdBy: 'user', manualOverride: true, note: dto.note ? String(dto.note).trim().slice(0, 500) || null : null,
        },
      });
      await tx.nutritionPlanItem.createMany({
        data: items.map((i, idx) => ({ planId: plan.id, kind: i.kind, name: i.name, foodProductId: i.foodProductId, gramsPerDay: i.gramsPerDay, kcalPer100g: i.kcalPer100g, timesPerDay: i.timesPerDay, note: i.note, sortOrder: idx })),
      });
    });
    return this.planView(petId);
  }

  /** Снятие активного плана (после этого снова можно сохранить автоматический расчёт) */
  async deactivatePlan(petId: string) {
    await this.prisma.nutritionPlan.updateMany({ where: { petId, isActive: true }, data: { isActive: false } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- кормления

  private date(v: string | undefined, label: string): Date | null {
    if (!v) return null;
    const d = new Date(v);
    if (isNaN(d.getTime())) throw this.err('feeding.date', `${label}: неверная дата`);
    return d;
  }

  /** Журнал кормлений за период (по умолчанию сегодня); отменённые приходят с признаком cancelled */
  async feedings(petId: string, from?: string, to?: string) {
    const start = this.date(from, 'from') ?? (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
    const end = this.date(to, 'to') ?? new Date(start.getTime() + 86_400_000);
    const rows = await this.prisma.feedingLog.findMany({ where: { petId, fedAt: { gte: start, lt: end } }, orderBy: { fedAt: 'asc' }, take: 500 });
    return rows.map((f) => ({ ...f, cancelled: !!f.cancelledAt }));
  }

  async cancelFeeding(petId: string, fid: string) {
    const f = await this.prisma.feedingLog.findFirst({ where: { id: fid, petId } });
    if (!f) throw new NotFoundException({ code: 'feeding.not_found', message: 'Кормление не найдено' });
    if (f.cancelledAt) return { ...f, cancelled: true };
    const upd = await this.prisma.feedingLog.update({ where: { id: f.id }, data: { cancelledAt: new Date() } });
    // запись активности создаётся вместе с кормлением — ищем её в окне ±1 минута
    const act = await this.prisma.activityLog.findFirst({ where: { petId, type: 'feeding', startedAt: { gte: new Date(f.fedAt.getTime() - 60_000), lte: new Date(f.fedAt.getTime() + 60_000) } } });
    if (act) await this.prisma.activityLog.delete({ where: { id: act.id } });
    return { ...upd, cancelled: true };
  }
}
