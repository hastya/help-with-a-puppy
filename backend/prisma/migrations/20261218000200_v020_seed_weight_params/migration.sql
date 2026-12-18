-- v0.2.0, этап 2.4. Параметры расчёта веса питомца (редактируются в админке, раздел «Расчёт веса») и права calc.*.
-- Комментарий для разработчика: идемпотентно — существующие значения FeatureFlag не перезаписываются (ON CONFLICT DO NOTHING),
-- права добавляются, только если их ещё нет. Значения по умолчанию = константы backend/src/domain/pet-calc.ts
-- и DEFAULT_WEIGHT_PARAMS в backend/src/domain/weight-params.ts (при изменении меняйте все три места).

INSERT INTO "FeatureFlag" ("key", "value", "description", "updatedAt") VALUES
  ('calc.weight.zones', '{"obesePct":25,"overPct":15,"underPct":-10,"criticalUnderPct":-20}'::jsonb, 'Расчёт веса питомца: пороги отклонения от p50, % (редактируется в админке)', NOW()),
  ('calc.weight.corridor', '{"p3":0.8,"p25":0.92,"p75":1.08,"p97":1.2}'::jsonb, 'Расчёт веса питомца: коридор нормы, доли от p50 (редактируется в админке)', NOW()),
  ('calc.weight.growth', '{"small":[[0,0.05],[1,0.15],[2,0.3],[3,0.45],[4,0.57],[6,0.8],[8,0.92],[10,1]],"medium":[[0,0.04],[1,0.1],[2,0.2],[3,0.33],[4,0.45],[6,0.67],[8,0.83],[10,0.93],[12,1]],"large":[[0,0.03],[1,0.07],[2,0.15],[3,0.25],[4,0.37],[6,0.6],[8,0.75],[10,0.85],[12,0.9],[15,0.96],[18,1]],"giant":[[0,0.02],[1,0.05],[2,0.1],[3,0.18],[4,0.28],[6,0.48],[9,0.7],[12,0.82],[18,0.95],[24,1]]}'::jsonb, 'Расчёт веса питомца: таблицы роста — доля взрослого веса по месяцам для размерных классов (редактируется в админке)', NOW())
ON CONFLICT ("key") DO NOTHING;

-- Права: менеджер и ветеринар редактируют параметры (calc.*); поддержка и аналитик только просматривают (calc.read).
UPDATE "AdminRole" SET "permissions" = array_append("permissions", 'calc.*'), "updatedAt" = NOW()
  WHERE "code" IN ('manager', 'veterinarian') AND NOT ('calc.*' = ANY("permissions"));
UPDATE "AdminRole" SET "permissions" = array_append("permissions", 'calc.read'), "updatedAt" = NOW()
  WHERE "code" IN ('support', 'analyst') AND NOT ('calc.read' = ANY("permissions"));
