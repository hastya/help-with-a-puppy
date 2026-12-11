import { ageMonths, growthP50, buildTrainingPlan, lifeStage, mealsPerDay, mer, portionGrams, rer, sizeClassByWeight, skillStatus, triage, vaccinationPlan, weightZone } from './pet-calc';

/** Unit-тесты расчётов (ТЗ §12 п.5–6: граничные значения статусов, MER и порции). Запуск: npm test */
describe('pet-calc', () => {
  it('классы размера по границам', () => {
    expect(sizeClassByWeight(10)).toBe('small');
    expect(sizeClassByWeight(10.01)).toBe('medium');
    expect(sizeClassByWeight(25)).toBe('medium');
    expect(sizeClassByWeight(25.01)).toBe('large');
    expect(sizeClassByWeight(40)).toBe('large');
    expect(sizeClassByWeight(40.5)).toBe('giant');
  });

  it('возраст = floor(days / 30.4375)', () => {
    expect(ageMonths(new Date('2026-01-01'), new Date('2026-01-31'))).toBe(0);
    expect(ageMonths(new Date('2026-01-01'), new Date('2026-02-01'))).toBe(1);
    expect(ageMonths(new Date('2025-01-01'), new Date('2026-01-01'))).toBe(11);
  });

  it('стадии: день до / в день / после порога', () => {
    expect(lifeStage(9, 'small')).toBe('puppy');
    expect(lifeStage(10, 'small')).toBe('adult');
    expect(lifeStage(119, 'small')).toBe('adult');
    expect(lifeStage(120, 'small')).toBe('senior');
    expect(lifeStage(23, 'giant')).toBe('puppy');
    expect(lifeStage(24, 'giant')).toBe('adult');
    expect(lifeStage(72, 'giant')).toBe('senior');
  });

  it('RER и MER', () => {
    expect(Math.round(rer(10))).toBe(394);
    const r = mer({ weightKg: 10, ageM: 36, stage: 'adult', isNeutered: true, activity: 'normal' });
    expect(r.k).toBe(1.6);
    expect(r.mer).toBe(630);
    expect(r.needsVetConsult).toBe(false);
    const p = mer({ weightKg: 3, ageM: 3, stage: 'puppy', isNeutered: false, activity: 'normal' });
    expect(p.k).toBe(3.0);
    const w = mer({ weightKg: 30, ageM: 48, stage: 'adult', isNeutered: false, activity: 'working' });
    expect(w.mer).toBe(round10(rer(30) * 1.8 * 1.6));
  });

  it('порции и кормления', () => {
    expect(portionGrams(630, 365)).toBe(175);
    expect(mealsPerDay(2, 'puppy', 'small')).toBe(5);
    expect(mealsPerDay(4, 'puppy', 'large')).toBe(3);
    expect(mealsPerDay(30, 'adult', 'large')).toBe(2);
  });

  it('кривая роста монотонна и достигает взрослого веса', () => {
    expect(growthP50(33, 4, 'large')).toBeCloseTo(12.21, 1);
    expect(growthP50(33, 18, 'large')).toBe(33);
    let prev = 0;
    for (let m = 0; m <= 24; m++) { const v = growthP50(60, m, 'giant'); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
  });

  it('зоны веса', () => {
    expect(weightZone(10, 10).zone).toBe('ok');
    expect(weightZone(11.6, 10).zone).toBe('over');
    expect(weightZone(12.6, 10).zone).toBe('obese');
    expect(weightZone(8.9, 10).zone).toBe('under');
    expect(weightZone(7.9, 10).zone).toBe('critical_under');
  });

  it('график прививок щенка', () => {
    const plan = vaccinationPlan(new Date('2026-10-01'), new Date('2026-10-20'));
    expect(plan[0].code).toBe('DEWORM');
    const d1 = plan.find((e) => e.code === 'DHPPIL' && e.doseNumber === 1)!;
    expect(d1.date.toISOString().slice(0, 10)).toBe('2026-11-26');
    const final = plan.find((e) => e.doseNumber === 3)!;
    expect((final.date.getTime() - new Date('2026-10-01').getTime()) / 86_400_000).toBeGreaterThanOrEqual(112);
  });

  it('взрослая без истории → ревакцинация', () => {
    const plan = vaccinationPlan(new Date('2020-01-01'), new Date('2026-10-20'), false);
    expect(plan.some((e) => e.title.includes('история неизвестна'))).toBe(true);
  });

  it('план дрессировки 4–8 недель, 3–5 навыков', () => {
    const skills = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, code: `c${i}`, category: i % 2 ? 'basic' : 'socialization', difficulty: 1 + (i % 3), minAgeMonths: 2, maxAgeMonths: null }));
    const p = buildTrainingPlan({ ageM: 3, stage: 'puppy', experience: 'none', goals: ['basic'], energyLevel: 4, trainability: 5, skills });
    expect(p.weeks).toBeGreaterThanOrEqual(4);
    expect(p.weeks).toBeLessThanOrEqual(8);
    expect(p.perWeek).toBe(5);
    expect(p.dailyMinutes).toBe(5);
  });

  it('статусы навыка и триаж', () => {
    expect(skillStatus(0, 0)).toBe('not_started');
    expect(skillStatus(5, 2)).toBe('learned');
    expect(skillStatus(5, 3)).toBe('mastered');
    expect(triage([{ baseUrgency: 'green', isRedFlag: true }], 0, 'adult', 30)).toBe('red');
    expect(triage([{ baseUrgency: 'yellow', isRedFlag: false }], 5, 'adult', 30)).toBe('orange');
    expect(triage([{ baseUrgency: 'green', isRedFlag: false }], 1, 'adult', 30)).toBe('green');
  });
});

function round10(v: number) {
  return Math.round(v / 10) * 10;
}
