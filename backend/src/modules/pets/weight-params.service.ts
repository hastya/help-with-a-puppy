import { Injectable, Logger } from '@nestjs/common';
import { DEFAULT_WEIGHT_PARAMS, validateWeightParams, WeightParams } from '../../domain/weight-params';
import { PrismaService } from '../../prisma/prisma.service';

const KEYS = { zones: 'calc.weight.zones', corridor: 'calc.weight.corridor', growth: 'calc.weight.growth' } as const;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Чтение/запись параметров расчёта веса в таблице FeatureFlag (ключи calc.weight.*). Кэш 30 с (правка применяется сразу
 * на этом инстансе и до 30 с на остальных — важно при нескольких репликах API на сервере).
 * Если в БД некорректные значения (например, правили вручную в разделе Feature flags) — пишется предупреждение в лог
 * и используются значения по умолчанию, расчёт не ломается.
 */
@Injectable()
export class WeightParamsService {
  private readonly log = new Logger(WeightParamsService.name);
  private cache: { at: number; value: WeightParams } | null = null;

  constructor(private prisma: PrismaService) {}

  async get(): Promise<WeightParams> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.value;
    let value = DEFAULT_WEIGHT_PARAMS;
    try {
      const rows = await this.prisma.featureFlag.findMany({ where: { key: { startsWith: 'calc.weight.' } } });
      const m: Record<string, unknown> = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      value = validateWeightParams({
        zones: m[KEYS.zones] ?? DEFAULT_WEIGHT_PARAMS.zones,
        corridor: m[KEYS.corridor] ?? DEFAULT_WEIGHT_PARAMS.corridor,
        growth: m[KEYS.growth] ?? DEFAULT_WEIGHT_PARAMS.growth,
      });
    } catch (e) {
      this.log.warn(`Параметры расчёта веса некорректны, используются значения по умолчанию: ${(e as Error).message}`);
      value = DEFAULT_WEIGHT_PARAMS;
    }
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Сохранить часть параметров. Валидация — по итоговому (объединённому) набору; некорректные данные бросают Error. */
  async save(patch: Partial<WeightParams>): Promise<{ before: WeightParams; after: WeightParams }> {
    this.cache = null;
    const before = await this.get();
    const after = validateWeightParams({ ...before, ...patch });
    for (const k of ['zones', 'corridor', 'growth'] as const) {
      if (patch[k] === undefined) continue;
      const value = after[k] as unknown as object;
      await this.prisma.featureFlag.upsert({
        where: { key: KEYS[k] },
        create: { key: KEYS[k], value: value as any, description: `Расчёт веса питомца: ${k} (редактируется в админке, раздел «Расчёт веса»)` },
        update: { value: value as any },
      });
    }
    this.cache = null;
    return { before, after };
  }

  /** Сброс к значениям по умолчанию */
  async reset() {
    return this.save({ zones: DEFAULT_WEIGHT_PARAMS.zones, corridor: DEFAULT_WEIGHT_PARAMS.corridor, growth: DEFAULT_WEIGHT_PARAMS.growth });
  }
}
