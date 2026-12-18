import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as calc from '../../domain/pet-calc';
import { weightZoneWith } from '../../domain/weight-params'; // v0.2.0 ДОБАВЛЕНО
import { PetsService } from './pets.service';
import { WeightParamsService } from './weight-params.service'; // v0.2.0 ДОБАВЛЕНО

/**
 * Отчётность (ТЗ §2.9). В тестовой версии агрегаты считаются «на лету» SQL-запросами.
 * TODO (prod): таблица daily_pet_metrics с инкрементальным пересчётом + ночной rebuild за 30 дней,
 * чтобы TTI отчётности был ≤2 с при 5 годах данных.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этапы 2.6 и 2.9):
 *  - ИЗМЕНЕНО (2.6): weightSeries() — зона веса (ожирение / избыточный вес / недобор) считается по параметрам из БД (WeightParamsService), а не по зашитым порогам
 *    calc.weightZone(). Раньше правка порогов в админке не влияла на отчёты и инсайты W01–W03. Формат ответа прежний.
 *  - ИЗМЕНЕНО (2.9): csv() — отменённые занятия (TrainingSession.status = cancelled) в выгрузку не попадают.
 */
@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private pets: PetsService, private weightParams: WeightParamsService) {}

  periodStart(period: string) {
    const d = new Date();
    const days = { week: 7, month: 30, quarter: 91, year: 365 }[period];
    return days ? new Date(d.getTime() - days * 86_400_000) : new Date(0);
  }

  /** Перевод просроченных плановых событий в overdue (дешёвая операция, вызывается при чтении) */
  async refreshOverdue(petId: string) {
    const y = new Date(Date.now() - 86_400_000);
    await this.prisma.petVaccination.updateMany({ where: { petId, status: 'planned', plannedDate: { lt: y } }, data: { status: 'overdue' } });
  }

  /** Ряд веса + коридор нормы p3…p97 по месяцам возраста */
  async weightSeries(petId: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: true } });
    const logs = await this.prisma.petWeightLog.findMany({ where: { petId }, orderBy: { measuredAt: 'asc' } });
    const maxAge = Math.max(calc.ageMonths(pet.birthDate) + 2, 3);
    const norm = [] as any[];
    for (let m = 0; m <= Math.min(maxAge, 36); m++) {
      const n = await this.pets.normP50(pet, m);
      norm.push({ ageMonths: m, date: new Date(pet.birthDate.getTime() + m * 30.4375 * 86_400_000).toISOString().slice(0, 10), ...n });
    }
    const current = logs.at(-1);
    const ageNow = calc.ageMonths(pet.birthDate);
    const nNow = await this.pets.normP50(pet, ageNow);
    const params = await this.weightParams.get(); // v0.2.0 ДОБАВЛЕНО
    // Red-flag: потеря >5% за 14 дней у взрослой (ТЗ §2.4.3)
    const twoWeeksAgo = [...logs].reverse().find((l) => l.measuredAt.getTime() <= Date.now() - 14 * 86_400_000);
    const rapidLoss = pet.lifeStage !== 'puppy' && current && twoWeeksAgo && (Number(twoWeeksAgo.weightKg) - Number(current.weightKg)) / Number(twoWeeksAgo.weightKg) > 0.05;
    return {
      logs: logs.map((l) => ({ id: l.id, date: l.measuredAt.toISOString().slice(0, 10), weightKg: Number(l.weightKg), bcsScore: l.bcsScore, note: l.note, ageMonths: calc.ageMonths(pet.birthDate, l.measuredAt) })),
      norm,
      // v0.2.0 ИЗМЕНЕНО: пороги зон из редактируемых параметров (было: calc.weightZone(...))
      status: current ? { ...weightZoneWith(params.zones, Number(current.weightKg), nNow.p50), p50: nNow.p50, rapidLoss: !!rapidLoss } : null,
      reminderEveryDays: pet.lifeStage === 'puppy' ? 7 : pet.lifeStage === 'senior' ? 15 : 30,
    };
  }

  async petReport(petId: string, userId: string, period: string) {
    const since = this.periodStart(period);
    await this.refreshOverdue(petId);
    const [weights, adherence, vacc, training, expenses, activity] = await Promise.all([
      this.weightSeries(petId),
      this.pets.adherence(petId, since),
      this.prisma.petVaccination.groupBy({ by: ['status'], where: { petId }, _count: true }),
      this.pets.training(petId),
      this.prisma.expense.groupBy({ by: ['categoryId'], where: { petId, userId, spentOn: { gte: since } }, _sum: { amount: true } }),
      this.prisma.activityLog.findMany({ where: { petId, startedAt: { gte: new Date(Date.now() - 120 * 86_400_000) } }, select: { type: true, startedAt: true } }),
    ]);
    const cats = await this.prisma.expenseCategory.findMany();
    const vc = Object.fromEntries(vacc.map((v) => [v.status, v._count]));
    const doneOnTime = vc.done ?? 0;
    const planned = (vc.done ?? 0) + (vc.overdue ?? 0) + (vc.skipped ?? 0);
    // Heatmap: кормление 1, прогулка 1, тренировка 2, лекарство 1, обработка 3 (ТЗ §2.9)
    const W: Record<string, number> = { feeding: 1, walk: 1, training: 2, medication: 1, treatment: 3 };
    const heat: Record<string, number> = {};
    activity.forEach((a) => { const k = a.startedAt.toISOString().slice(0, 10); heat[k] = (heat[k] ?? 0) + (W[a.type] ?? 1); });
    return {
      period,
      weight: weights,
      medicationAdherence: adherence,
      vaccinationCoverage: { ...vc, pct: planned ? Math.round((doneOnTime / planned) * 100) : null },
      training: { progressPct: training.progressPct, totalMinutes: training.totalMinutes, sessions: training.sessionsCount },
      expenses: expenses.map((e) => { const c = cats.find((x) => x.id === e.categoryId); return { categoryId: e.categoryId, code: c?.code, nameRu: c?.nameRu, colorHex: c?.colorHex, total: Number(e._sum.amount ?? 0) }; }),
      heatmap: Object.entries(heat).map(([date, score]) => ({ date, score })).sort((a, b) => a.date.localeCompare(b.date)),
      insights: this.insights(weights.status, adherence.pct, vc.overdue ?? 0, training.progressPct),
    };
  }

  /** Rule-based инсайты (ТЗ §2.9): детерминированные правила, без генерации текста */
  insights(w: any, adherencePct: number | null, overdue: number, trainingPct: number) {
    const out: { code: string; severity: 'info' | 'warning' | 'critical'; text: string; deeplink: string; medical?: boolean }[] = [];
    if (w?.zone === 'obese') out.push({ code: 'W01', severity: 'critical', text: `Вес выше нормы на ${Math.round(w.deviationPct)}%. Обсудите с ветеринаром программу снижения веса.`, deeplink: 'hwp://health/weight', medical: true });
    else if (w?.zone === 'over') out.push({ code: 'W02', severity: 'warning', text: `Вес выше нормы на ${Math.round(w.deviationPct)}%. Проверьте порции в разделе «Питание».`, deeplink: 'hwp://nutrition', medical: true });
    if (w?.zone === 'under' || w?.zone === 'critical_under') out.push({ code: 'W03', severity: w.zone === 'critical_under' ? 'critical' : 'warning', text: `Вес ниже нормы на ${Math.abs(Math.round(w.deviationPct))}%.`, deeplink: 'hwp://health/weight', medical: true });
    if (w?.rapidLoss) out.push({ code: 'W04', severity: 'critical', text: 'Потеря более 5% веса за 14 дней — рекомендуется визит к ветеринару.', deeplink: 'hwp://health/symptoms', medical: true });
    if (adherencePct !== null && adherencePct < 80) out.push({ code: 'M01', severity: 'warning', text: `Соблюдение курса лекарств ${adherencePct}%. Включите напоминания-повторы.`, deeplink: 'hwp://health/meds' });
    if (overdue > 0) out.push({ code: 'V01', severity: 'warning', text: `Просрочено прививок: ${overdue}. Запланируйте визит в клинику.`, deeplink: 'hwp://health/vaccinations', medical: true });
    if (trainingPct >= 50) out.push({ code: 'T01', severity: 'info', text: `Отличный прогресс: освоено ${trainingPct}% навыков плана.`, deeplink: 'hwp://training' });
    return out;
  }

  async csv(petId: string) {
    const [pet, weights, vacc, sessions] = await Promise.all([
      this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { breed: true } }),
      this.prisma.petWeightLog.findMany({ where: { petId }, orderBy: { measuredAt: 'asc' } }),
      this.prisma.petVaccination.findMany({ where: { petId }, orderBy: { plannedDate: 'asc' } }),
      this.prisma.trainingSession.findMany({ where: { petId, status: { not: 'cancelled' } }, orderBy: { startedAt: 'asc' } }), // v0.2.0 ИЗМЕНЕНО (2.9)
    ]);
    const rows = [['Раздел', 'Дата', 'Показатель', 'Значение', 'Примечание']];
    rows.push(['Питомец', pet.birthDate.toISOString().slice(0, 10), pet.name, pet.breed.nameRu, pet.lifeStage]);
    weights.forEach((w) => rows.push(['Вес', w.measuredAt.toISOString().slice(0, 10), 'кг', String(w.weightKg).replace('.', ','), w.note ?? '']));
    vacc.forEach((v) => rows.push(['Прививка', (v.performedDate ?? v.plannedDate)?.toISOString().slice(0, 10) ?? '', v.title, v.status, v.productName ?? '']));
    sessions.forEach((s) => rows.push(['Тренировка', s.startedAt.toISOString().slice(0, 10), 'мин', String(s.durationMin), s.note ?? '']));
    return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  }
}
