import type { SizeClass } from './pet-calc';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Редактируемые параметры расчёта веса питомца (правки от 18.12.2026: «вывести администратору формулу расчёта веса с возможностью редактирования»).
 * Чистые функции без NestJS/Prisma. Формулы те же, что в pet-calc.ts (growthP50, normCorridor, weightZone), но числа берутся из параметров.
 *  - DEFAULT_WEIGHT_PARAMS — значения по умолчанию = текущие константы pet-calc.ts (GROWTH_TABLE, normCorridor, weightZone).
 *    Если меняете дефолты в коде — меняйте оба файла и миграцию-сид 20261218000200. В Android (PetCalc.kt) формулы дублируются — этап 4.
 *  - Хранение: таблица FeatureFlag, ключи calc.weight.zones / calc.weight.corridor / calc.weight.growth (отдельной таблицы не заводим).
 */
export interface WeightZones { obesePct: number; overPct: number; underPct: number; criticalUnderPct: number }
export interface WeightCorridor { p3: number; p25: number; p75: number; p97: number }
export type GrowthTable = Record<SizeClass, [number, number][]>;
export interface WeightParams { zones: WeightZones; corridor: WeightCorridor; growth: GrowthTable }
export type WeightZoneCode = 'ok' | 'over' | 'obese' | 'under' | 'critical_under';

export const DEFAULT_WEIGHT_PARAMS: WeightParams = {
  zones: { obesePct: 25, overPct: 15, underPct: -10, criticalUnderPct: -20 },
  corridor: { p3: 0.8, p25: 0.92, p75: 1.08, p97: 1.2 },
  growth: {
    small: [[0, 0.05], [1, 0.15], [2, 0.3], [3, 0.45], [4, 0.57], [6, 0.8], [8, 0.92], [10, 1]],
    medium: [[0, 0.04], [1, 0.1], [2, 0.2], [3, 0.33], [4, 0.45], [6, 0.67], [8, 0.83], [10, 0.93], [12, 1]],
    large: [[0, 0.03], [1, 0.07], [2, 0.15], [3, 0.25], [4, 0.37], [6, 0.6], [8, 0.75], [10, 0.85], [12, 0.9], [15, 0.96], [18, 1]],
    giant: [[0, 0.02], [1, 0.05], [2, 0.1], [3, 0.18], [4, 0.28], [6, 0.48], [9, 0.7], [12, 0.82], [18, 0.95], [24, 1]],
  },
};

export const ZONE_LABELS_RU: Record<WeightZoneCode, string> = {
  ok: 'Норма',
  over: 'Избыточный вес',
  obese: 'Ожирение',
  under: 'Недобор веса',
  critical_under: 'Критический недобор веса',
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const SIZES: SizeClass[] = ['small', 'medium', 'large', 'giant'];

/** Проверка и нормализация параметров. Выбрасывает Error с понятным сообщением (контроллер превращает его в 400). */
export function validateWeightParams(p: any): WeightParams {
  const z = p?.zones;
  if (!z || ![z.obesePct, z.overPct, z.underPct, z.criticalUnderPct].every(isNum)) throw new Error('Пороги отклонения: нужны числа obesePct, overPct, underPct, criticalUnderPct');
  if (!(z.overPct > 0 && z.obesePct > z.overPct && z.obesePct <= 200)) throw new Error('Пороги избытка: 0 < «избыточный вес» < «ожирение» ≤ 200 (%)');
  if (!(z.underPct < 0 && z.criticalUnderPct < z.underPct && z.criticalUnderPct >= -90)) throw new Error('Пороги недобора: −90 ≤ «критический недобор» < «недобор» < 0 (%)');
  const c = p?.corridor;
  if (!c || ![c.p3, c.p25, c.p75, c.p97].every(isNum)) throw new Error('Коридор нормы: нужны числа p3, p25, p75, p97 (доли от p50)');
  if (!(c.p3 > 0 && c.p3 < c.p25 && c.p25 < 1 && c.p75 > 1 && c.p75 < c.p97 && c.p97 <= 2)) throw new Error('Коридор нормы: 0 < p3 < p25 < 1 < p75 < p97 ≤ 2');
  const g = p?.growth;
  const growth = {} as GrowthTable;
  for (const s of SIZES) {
    const t = g?.[s];
    if (!Array.isArray(t) || t.length < 2 || t.length > 40) throw new Error(`Таблица роста «${s}»: от 2 до 40 точек [месяц, доля взрослого веса]`);
    t.forEach((pt: unknown, i: number) => {
      if (!Array.isArray(pt) || pt.length !== 2 || !isNum(pt[0]) || !isNum(pt[1])) throw new Error(`Таблица роста «${s}», точка ${i + 1}: нужна пара чисел [месяц, доля]`);
      if (i === 0 && pt[0] !== 0) throw new Error(`Таблица роста «${s}»: первая точка должна быть на 0 месяцев`);
      if (!(pt[1] > 0 && pt[1] <= 1)) throw new Error(`Таблица роста «${s}», точка ${i + 1}: доля должна быть в диапазоне (0; 1]`);
      if (i > 0 && !(pt[0] > t[i - 1][0] && pt[1] >= t[i - 1][1])) throw new Error(`Таблица роста «${s}», точка ${i + 1}: месяцы должны расти, доля — не убывать`);
    });
    if (Math.abs(t[t.length - 1][1] - 1) > 1e-9) throw new Error(`Таблица роста «${s}»: последняя доля должна быть равна 1 (взрослый вес)`);
    growth[s] = t.map((pt: [number, number]) => [pt[0], pt[1]] as [number, number]);
  }
  return {
    zones: { obesePct: z.obesePct, overPct: z.overPct, underPct: z.underPct, criticalUnderPct: z.criticalUnderPct },
    corridor: { p3: c.p3, p25: c.p25, p75: c.p75, p97: c.p97 },
    growth,
  };
}

/** Доля взрослого веса на возрасте ageM месяцев (линейная интерполяция по таблице роста) */
export function growthFraction(table: [number, number][], ageM: number): number {
  if (ageM >= table[table.length - 1][0]) return 1;
  for (let i = 1; i < table.length; i++) {
    const [m1, f1] = table[i];
    const [m0, f0] = table[i - 1];
    if (ageM <= m1) return f0 + ((f1 - f0) * (ageM - m0)) / (m1 - m0);
  }
  return 1;
}

/** p50 = взрослый вес × доля роста (не менее 0,1 кг) — аналог growthP50() из pet-calc.ts */
export function growthP50With(params: WeightParams, adultKg: number, ageM: number, size: SizeClass): number {
  const t = params.growth[size];
  if (ageM >= t[t.length - 1][0]) return adultKg;
  return Math.max(0.1, adultKg * growthFraction(t, ageM));
}

/** Коридор нормы — аналог normCorridor() из pet-calc.ts */
export function corridorWith(c: WeightCorridor, p50: number) {
  return { p3: p50 * c.p3, p25: p50 * c.p25, p50, p75: p50 * c.p75, p97: p50 * c.p97 };
}

/** Зона отклонения от p50 — аналог weightZone() из pet-calc.ts */
export function weightZoneWith(z: WeightZones, weightKg: number, p50: number): { deviationPct: number; zone: WeightZoneCode; color: 'green' | 'amber' | 'red' } {
  const d = ((weightKg - p50) / p50) * 100;
  if (d > z.obesePct) return { deviationPct: d, zone: 'obese', color: 'red' };
  if (d > z.overPct) return { deviationPct: d, zone: 'over', color: 'amber' };
  if (d < z.criticalUnderPct) return { deviationPct: d, zone: 'critical_under', color: 'red' };
  if (d < z.underPct) return { deviationPct: d, zone: 'under', color: 'amber' };
  return { deviationPct: d, zone: 'ok', color: 'green' };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface WeightFormulaInput {
  params: WeightParams;
  sex: 'male' | 'female';
  isMixed: boolean;
  adultKg: number;
  ageM: number;
  sizeClass: SizeClass;
  normSource: string; // breed_norms | growth_curve_seed
  p50: number;
  weightKg: number | null;
}

/** Пошаговое объяснение расчёта с подставленными числами — для отображения администратору */
export function buildWeightFormula(i: WeightFormulaInput) {
  const { params: p } = i;
  const steps: { title: string; formula: string; value: string }[] = [];
  steps.push({
    title: 'Взрослый вес',
    formula: i.isMixed ? 'Метис: ожидаемый взрослый вес, указанный при регистрации' : `Медиана взрослого веса породы для пола «${i.sex === 'male' ? 'кобель' : 'сука'}»`,
    value: `${r2(i.adultKg)} кг`,
  });
  if (i.normSource === 'breed_norms') {
    steps.push({ title: 'Ожидаемый вес p50', formula: `Значение из ветеринарной таблицы норм породы (BreedNorm) для возраста ${Math.min(i.ageM, 36)} мес.`, value: `${r2(i.p50)} кг` });
  } else {
    const t = p.growth[i.sizeClass];
    const f = growthFraction(t, i.ageM);
    steps.push({ title: `Доля взрослого веса в ${i.ageM} мес. (класс «${i.sizeClass}»)`, formula: 'Интерполяция по таблице роста для этого размерного класса', value: String(r2(f)) });
    steps.push({ title: 'Ожидаемый вес p50', formula: `p50 = взрослый вес × доля = ${r2(i.adultKg)} × ${r2(f)}`, value: `${r2(i.p50)} кг` });
  }
  const c = corridorWith(p.corridor, i.p50);
  steps.push({
    title: 'Коридор нормы',
    formula: `p3 = p50 × ${p.corridor.p3}; p25 = p50 × ${p.corridor.p25}; p75 = p50 × ${p.corridor.p75}; p97 = p50 × ${p.corridor.p97}`,
    value: `p3 ${r2(c.p3)} / p25 ${r2(c.p25)} / p50 ${r2(c.p50)} / p75 ${r2(c.p75)} / p97 ${r2(c.p97)} кг`,
  });
  let verdict: { zone: WeightZoneCode; label: string; color: 'green' | 'amber' | 'red'; deviationPct: number } | null = null;
  if (i.weightKg != null) {
    const z = weightZoneWith(p.zones, i.weightKg, i.p50);
    verdict = { zone: z.zone, label: ZONE_LABELS_RU[z.zone], color: z.color, deviationPct: r2(z.deviationPct) };
    steps.push({ title: 'Отклонение от p50', formula: `(${r2(i.weightKg)} − ${r2(i.p50)}) ÷ ${r2(i.p50)} × 100`, value: `${r2(z.deviationPct)} %` });
    steps.push({
      title: 'Вывод',
      formula: `Больше +${p.zones.obesePct}% — ожирение; больше +${p.zones.overPct}% — избыточный вес; меньше ${p.zones.underPct}% — недобор; меньше ${p.zones.criticalUnderPct}% — критический недобор`,
      value: ZONE_LABELS_RU[z.zone],
    });
  }
  return { steps, verdict, corridor: { p3: r2(c.p3), p25: r2(c.p25), p50: r2(c.p50), p75: r2(c.p75), p97: r2(c.p97) } };
}
