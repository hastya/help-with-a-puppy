/**
 * Детерминированные расчёты предметной области (ТЗ §2.4.2, §2.4.3, §2.6.1, §2.7, §2.8.1).
 *
 * ДЛЯ РАЗРАБОТЧИКА:
 *  - Модуль НЕ зависит от NestJS/Prisma — чистые функции, покрыты unit-тестами (pet-calc.spec.ts).
 *    Требование ТЗ §8.3: покрытие расчётов и графиков прививок — 100%.
 *  - Те же формулы продублированы на Android (android/.../domain/PetCalc.kt) для offline-режима.
 *    При изменении формул меняйте ОБЕ реализации и тесты.
 */

export type SizeClass = 'small' | 'medium' | 'large' | 'giant';
export type LifeStage = 'puppy' | 'adult' | 'senior';
export type Activity = 'low' | 'normal' | 'high' | 'working';

/** Пороги стадий в месяцах (ТЗ §2.4.2). В БД — таблица LifeStageRule, это значения по умолчанию. */
export const DEFAULT_STAGE_RULES: Record<SizeClass, { puppyUntilM: number; seniorFromM: number }> = {
  small: { puppyUntilM: 10, seniorFromM: 120 },
  medium: { puppyUntilM: 12, seniorFromM: 96 },
  large: { puppyUntilM: 18, seniorFromM: 84 },
  giant: { puppyUntilM: 24, seniorFromM: 72 },
};

/** Класс размера по ожидаемому взрослому весу (медиана по полу) */
export function sizeClassByWeight(adultWeightKg: number): SizeClass {
  if (adultWeightKg <= 10) return 'small';
  if (adultWeightKg <= 25) return 'medium';
  if (adultWeightKg <= 40) return 'large';
  return 'giant';
}

/** Возраст в месяцах = floor(days / 30.4375) (ТЗ §2.4.2) */
export function ageMonths(birthDate: Date, today: Date = new Date()): number {
  const days = Math.floor((Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) -
    Date.UTC(birthDate.getUTCFullYear(), birthDate.getUTCMonth(), birthDate.getUTCDate())) / 86_400_000);
  return Math.max(0, Math.floor(days / 30.4375));
}

export function lifeStage(ageM: number, size: SizeClass, rules = DEFAULT_STAGE_RULES): LifeStage {
  const r = rules[size];
  if (ageM < r.puppyUntilM) return 'puppy';
  if (ageM >= r.seniorFromM) return 'senior';
  return 'adult';
}

export const round = (v: number, step: number) => Math.round(v / step) * step;

/** RER (ккал/сут) = 70 × вес^0.75 */
export function rer(weightKg: number): number {
  return 70 * Math.pow(weightKg, 0.75);
}

const ACTIVITY_MULT: Record<Activity, number> = { low: 0.9, normal: 1.0, high: 1.2, working: 1.6 };

export interface MerInput {
  weightKg: number;
  ageM: number;
  stage: LifeStage;
  isNeutered: boolean;
  activity: Activity;
  goal?: 'maintain' | 'lose' | 'gain';
  idealWeightKg?: number;
}

export interface MerResult {
  rer: number;
  mer: number;
  k: number;
  reason: string;
  needsVetConsult: boolean;
}

/** MER = RER × k × множитель активности, ТЗ §2.8.1 (округление ккал до 10) */
export function mer(i: MerInput): MerResult {
  let k: number;
  let reason: string;
  let base = rer(i.weightKg);
  if (i.goal === 'lose' && i.idealWeightKg) {
    base = rer(i.idealWeightKg);
    k = 1.0;
    reason = 'Снижение веса: 1.0 × RER(идеальный вес)';
  } else if (i.goal === 'gain') {
    k = 1.3;
    reason = 'Набор веса: 1.3 × RER(текущий)';
  } else if (i.stage === 'puppy') {
    k = i.ageM < 4 ? 3.0 : 2.0;
    reason = i.ageM < 4 ? 'Щенок младше 4 мес' : 'Щенок от 4 мес до порога взрослости';
  } else if (i.stage === 'senior') {
    k = 1.4;
    reason = 'Пожилая собака';
  } else {
    k = i.isNeutered ? 1.6 : 1.8;
    reason = i.isNeutered ? 'Взрослая стерилизованная' : 'Взрослая нестерилизованная';
  }
  const actMult = i.goal === 'lose' ? 1 : ACTIVITY_MULT[i.activity];
  const merRaw = base * k * actMult;
  const rerVal = rer(i.weightKg);
  // Защита: вне [0.5×RER; 4×RER] — блокировка автоприменения, нужна консультация ветеринара
  const needsVetConsult = merRaw < 0.5 * rerVal || merRaw > 4 * rerVal;
  return { rer: round(rerVal, 10), mer: round(merRaw, 10), k, reason, needsVetConsult };
}

/** Число кормлений в сутки (ТЗ §2.8.1) */
export function mealsPerDay(ageM: number, stage: LifeStage, size: SizeClass): number {
  if (stage === 'puppy') {
    if (ageM < 3) return size === 'small' ? 5 : 4;
    if (ageM < 6) return 3;
    return 2;
  }
  if (stage === 'senior') return 3;
  return 2;
}

/** Суточная порция в граммах (округление до 5 г) */
export function portionGrams(merKcal: number, kcalPer100g: number) {
  return round((merKcal / kcalPer100g) * 100, 5);
}

// ---------------------------------------------------------------- нормы веса ----

/**
 * Доля взрослого веса по возрасту (мес) для размерных классов — ориентировочные кривые роста
 * (seed-гипотеза до загрузки ветеринарных перцентилей в BreedNorm, ТЗ §9.2). Линейная интерполяция.
 */
const GROWTH_TABLE: Record<SizeClass, [number, number][]> = {
  small: [[0, 0.05], [1, 0.15], [2, 0.3], [3, 0.45], [4, 0.57], [6, 0.8], [8, 0.92], [10, 1]],
  medium: [[0, 0.04], [1, 0.1], [2, 0.2], [3, 0.33], [4, 0.45], [6, 0.67], [8, 0.83], [10, 0.93], [12, 1]],
  large: [[0, 0.03], [1, 0.07], [2, 0.15], [3, 0.25], [4, 0.37], [6, 0.6], [8, 0.75], [10, 0.85], [12, 0.9], [15, 0.96], [18, 1]],
  giant: [[0, 0.02], [1, 0.05], [2, 0.1], [3, 0.18], [4, 0.28], [6, 0.48], [9, 0.7], [12, 0.82], [18, 0.95], [24, 1]],
};

export function growthP50(adultKg: number, ageM: number, size: SizeClass): number {
  const t = GROWTH_TABLE[size];
  if (ageM >= t[t.length - 1][0]) return adultKg;
  for (let i = 1; i < t.length; i++) {
    const [m1, f1] = t[i];
    const [m0, f0] = t[i - 1];
    if (ageM <= m1) return Math.max(0.1, adultKg * (f0 + ((f1 - f0) * (ageM - m0)) / (m1 - m0)));
  }
  return adultKg;
}

export function normCorridor(p50: number) {
  return { p3: p50 * 0.8, p25: p50 * 0.92, p50, p75: p50 * 1.08, p97: p50 * 1.2 };
}

export type WeightZone = 'ok' | 'over' | 'obese' | 'under' | 'critical_under';

/** Отклонение от p50 (ТЗ §2.4.3): >+15% amber, >+25% red; <−10% amber, <−20% red */
export function weightZone(weightKg: number, p50: number): { deviationPct: number; zone: WeightZone; color: 'green' | 'amber' | 'red' } {
  const d = ((weightKg - p50) / p50) * 100;
  if (d > 25) return { deviationPct: d, zone: 'obese', color: 'red' };
  if (d > 15) return { deviationPct: d, zone: 'over', color: 'amber' };
  if (d < -20) return { deviationPct: d, zone: 'critical_under', color: 'red' };
  if (d < -10) return { deviationPct: d, zone: 'under', color: 'amber' };
  return { deviationPct: d, zone: 'ok', color: 'green' };
}

// ---------------------------------------------------------------- прививки ----

export interface PlannedEvent {
  code: string;
  title: string;
  doseNumber?: number;
  date: Date;
  mandatory: boolean;
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const addWeeks = (d: Date, n: number) => addDays(d, n * 7);

/**
 * Базовый протокол РФ (ТЗ §2.6.1, seed; редактируется ветеринаром в админке):
 *  - дегельминтизация за 10–14 дней до вакцинации;
 *  - DHPPiL доза 1 — 8 нед, доза 2 — +21–28 дней, финальная ≥16 нед;
 *  - бешенство ≥12 нед (вместе с дозой 2);
 *  - ревакцинация комплексная и от бешенства — через 12 мес, далее ежегодно.
 * Для взрослой собаки без истории: «История неизвестна» → ревакцинация ближайшая.
 */
export function vaccinationPlan(birthDate: Date, today: Date = new Date(), historyKnown = true): PlannedEvent[] {
  const ageW = Math.floor((today.getTime() - birthDate.getTime()) / (7 * 86_400_000));
  const ev: PlannedEvent[] = [];
  if (ageW < 16 || historyKnown) {
    const d1 = addWeeks(birthDate, 8);
    const d2 = addDays(d1, 28);
    const d3 = addWeeks(birthDate, 16) > addDays(d2, 21) ? addWeeks(birthDate, 16) : addDays(d2, 21);
    ev.push({ code: 'DEWORM', title: 'Дегельминтизация перед вакцинацией', date: addDays(d1, -12), mandatory: true });
    ev.push({ code: 'DHPPIL', title: 'Комплексная вакцина DHPPiL, доза 1', doseNumber: 1, date: d1, mandatory: true });
    ev.push({ code: 'DHPPIL', title: 'Комплексная вакцина DHPPiL, доза 2', doseNumber: 2, date: d2, mandatory: true });
    ev.push({ code: 'RABIES', title: 'Бешенство', doseNumber: 1, date: d2, mandatory: true });
    ev.push({ code: 'DHPPIL', title: 'Комплексная вакцина DHPPiL, финальная доза (≥16 нед)', doseNumber: 3, date: d3, mandatory: true });
    ev.push({ code: 'DHPPIL', title: 'Ревакцинация комплексная (ежегодно)', doseNumber: 4, date: addDays(d3, 365), mandatory: true });
    ev.push({ code: 'RABIES', title: 'Ревакцинация от бешенства (ежегодно, требование РФ)', doseNumber: 2, date: addDays(d2, 365), mandatory: true });
  } else {
    ev.push({ code: 'DEWORM', title: 'Дегельминтизация перед вакцинацией', date: addDays(today, 7), mandatory: true });
    ev.push({ code: 'DHPPIL', title: 'Ревакцинация комплексная (история неизвестна)', date: addDays(today, 19), mandatory: true });
    ev.push({ code: 'RABIES', title: 'Ревакцинация от бешенства (история неизвестна)', date: addDays(today, 19), mandatory: true });
  }
  return ev;
}

/** Статус планового события с учётом даты (planned → overdue) */
export function eventStatus(planned: Date, done: boolean, today: Date = new Date()): 'planned' | 'done' | 'overdue' {
  if (done) return 'done';
  return planned.getTime() < today.getTime() - 86_400_000 ? 'overdue' : 'planned';
}

// ---------------------------------------------------------------- дрессировка ----

export interface SkillLite {
  id: string;
  code: string;
  category: string;
  difficulty: number;
  minAgeMonths: number;
  maxAgeMonths: number | null;
}

export interface PlanInput {
  ageM: number;
  stage: LifeStage;
  experience: 'none' | 'basic' | 'experienced' | 'pro' | string | null;
  goals: string[];
  energyLevel: number; // 1..5 из карточки породы
  trainability: number; // 1..5
  skills: SkillLite[];
  learnedSkillIds?: string[];
}

/**
 * Rule-based план (ТЗ §2.7): 4–8 недель, 3–5 навыков в неделю, 5–15 минут в день.
 * Приоритет категорий зависит от целей владельца и стадии; трудность ограничена опытом.
 */
export function buildTrainingPlan(i: PlanInput) {
  const maxDifficulty = { none: 2, basic: 3, experienced: 4, pro: 5 }[i.experience ?? 'none'] ?? 2;
  const goalCat: Record<string, string[]> = {
    basic: ['basic'], obedience: ['obedience', 'basic'], socialization: ['socialization'],
    household: ['household'], tricks: ['tricks'], correction: ['correction'], sport: ['obedience', 'tricks'],
  };
  const prio = new Map<string, number>();
  const stageCats = i.stage === 'puppy' ? ['basic', 'socialization', 'household'] : ['obedience', 'basic', 'correction'];
  stageCats.forEach((c, idx) => prio.set(c, 10 - idx));
  i.goals.forEach((g) => (goalCat[g] ?? []).forEach((c) => prio.set(c, (prio.get(c) ?? 0) + 5)));

  const learned = new Set(i.learnedSkillIds ?? []);
  const eligible = i.skills
    .filter((s) => s.minAgeMonths <= Math.max(i.ageM, 2) && (s.maxAgeMonths == null || s.maxAgeMonths >= i.ageM))
    .filter((s) => s.difficulty <= maxDifficulty && !learned.has(s.id))
    .sort((a, b) => (prio.get(b.category) ?? 0) - (prio.get(a.category) ?? 0) || a.difficulty - b.difficulty || a.code.localeCompare(b.code));

  const perWeek = i.trainability >= 4 ? 5 : i.trainability <= 2 ? 3 : 4;
  const weeks = Math.min(8, Math.max(4, Math.ceil(eligible.length / perWeek)));
  const items = eligible.slice(0, weeks * perWeek).map((s, idx) => ({
    skillId: s.id,
    weekNumber: Math.floor(idx / perWeek) + 1,
    orderIndex: idx % perWeek,
    targetReps: s.difficulty >= 3 ? 15 : 10,
  }));
  const dailyMinutes = i.stage === 'puppy' ? (i.ageM < 4 ? 5 : 10) : i.energyLevel >= 4 ? 15 : 10;
  return { weeks, perWeek, dailyMinutes, items };
}

/** Статус навыка: learned — 5 успешных сессий; mastered — 5 успешных в 3 разных локациях */
export function skillStatus(successCount: number, distinctLocations: number): 'not_started' | 'in_progress' | 'learned' | 'mastered' {
  if (successCount <= 0) return 'not_started';
  if (successCount >= 5 && distinctLocations >= 3) return 'mastered';
  if (successCount >= 5) return 'learned';
  return 'in_progress';
}

// ---------------------------------------------------------------- триаж ----

export type Urgency = 'red' | 'orange' | 'yellow' | 'green';
const ORDER: Urgency[] = ['green', 'yellow', 'orange', 'red'];

/**
 * Упрощённый триаж (ТЗ §2.6.5): максимум уровней выбранных симптомов; red-flag → немедленно RED;
 * длительность >3 дней или щенок <4 мес / пожилая повышают уровень на 1 (кроме red).
 */
export function triage(symptoms: { baseUrgency: Urgency; isRedFlag: boolean }[], durationDays: number, stage: LifeStage, ageM: number): Urgency {
  if (symptoms.some((s) => s.isRedFlag)) return 'red';
  let lvl = symptoms.reduce((m, s) => Math.max(m, ORDER.indexOf(s.baseUrgency)), 0);
  if (durationDays > 3 || (stage === 'puppy' && ageM < 4) || stage === 'senior') lvl = Math.min(lvl + 1, 2);
  if (symptoms.length >= 3) lvl = Math.min(Math.max(lvl, 2), 3);
  return ORDER[lvl];
}
