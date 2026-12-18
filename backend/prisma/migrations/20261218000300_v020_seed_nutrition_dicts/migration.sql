-- v0.2.0, этап 2.10 (питание). Значения выпадающих списков плана питания. Редактируются из админки (DictionaryItem), в коде есть запасные значения на случай пустой группы.
-- Повторный запуск безопасен: существующие записи не перезаписываются.
INSERT INTO "DictionaryItem" ("id", "group", "code", "nameRu", "sortOrder", "isActive", "updatedAt") VALUES
  (gen_random_uuid(), 'diet_type', 'kibble', 'Сухой корм', 1, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'diet_type', 'wet', 'Влажный корм', 2, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'diet_type', 'natural', 'Натуральное питание', 3, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'diet_type', 'mixed', 'Смешанное питание', 4, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'food_kind', 'food', 'Корм', 1, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'food_kind', 'porridge', 'Каша', 2, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'food_kind', 'meat', 'Мясо', 3, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'food_kind', 'vitamins', 'Витамины', 4, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'food_kind', 'treats', 'Лакомства', 5, true, CURRENT_TIMESTAMP)
ON CONFLICT ("group", "code") DO NOTHING;
