-- v0.2.0, этап 2.1. Начальные данные (идемпотентно: ON CONFLICT DO NOTHING).
-- Комментарий для разработчика: файл только добавляет строки; существующие роли и значения не затрагиваются.
-- Запускается автоматически вместе с остальными миграциями: npx prisma migrate deploy.

-- Системные роли админки и их права (права для НОВЫХ разделов v0.2.0; прежние права по справочникам заданы в dictionaries.config.ts через roles[]).
INSERT INTO "AdminRole" ("id", "code", "nameRu", "description", "permissions", "isSystem", "updatedAt") VALUES
  (gen_random_uuid(), 'superadmin', 'Суперадминистратор', 'Полный доступ ко всем функциям, данным, справочникам, аналитике и статистике', ARRAY['*']::TEXT[], true, NOW()),
  (gen_random_uuid(), 'manager', 'Менеджер', 'Пользователи, питомцы, обращения, видео, организация, почта', ARRAY['users.*','pets.*','support.*','video.*','mail.read','org.edit','nutrition.edit','analytics.read']::TEXT[], true, NOW()),
  (gen_random_uuid(), 'content', 'Контент-менеджер', 'Справочники контента и видео', ARRAY['video.*','analytics.read']::TEXT[], true, NOW()),
  (gen_random_uuid(), 'veterinarian', 'Ветеринар', 'Видит питомцев и пользователей, редактирует план питания; без доступа к контенту', ARRAY['pets.read','pets.edit','users.read','nutrition.edit']::TEXT[], true, NOW()),
  (gen_random_uuid(), 'support', 'Поддержка', 'Обращения пользователей, просмотр пользователей и питомцев, почтовый журнал', ARRAY['users.read','pets.read','support.*','mail.read']::TEXT[], true, NOW()),
  (gen_random_uuid(), 'analyst', 'Аналитик', 'Просмотр данных и аналитики', ARRAY['users.read','pets.read','analytics.read']::TEXT[], true, NOW())
ON CONFLICT ("code") DO NOTHING;

-- Значения списка «Спектр действия» препаратов от паразитов
INSERT INTO "DictionaryItem" ("id", "group", "code", "nameRu", "sortOrder", "isActive", "updatedAt") VALUES
  (gen_random_uuid(), 'spectrum', 'ticks', 'Клещи', 10, true, NOW()),
  (gen_random_uuid(), 'spectrum', 'fleas', 'Блохи', 20, true, NOW()),
  (gen_random_uuid(), 'spectrum', 'helminths', 'Гельминты (глисты)', 30, true, NOW()),
  (gen_random_uuid(), 'spectrum', 'mosquitoes', 'Комары (профилактика дирофиляриоза)', 40, true, NOW()),
  (gen_random_uuid(), 'spectrum', 'lice', 'Власоеды и вши', 50, true, NOW())
ON CONFLICT ("group", "code") DO NOTHING;

-- Значения списка «Мессенджер» для контактов пользователя
INSERT INTO "DictionaryItem" ("id", "group", "code", "nameRu", "sortOrder", "isActive", "updatedAt") VALUES
  (gen_random_uuid(), 'messenger', 'telegram', 'Telegram', 10, true, NOW()),
  (gen_random_uuid(), 'messenger', 'whatsapp', 'WhatsApp', 20, true, NOW()),
  (gen_random_uuid(), 'messenger', 'max', 'MAX', 30, true, NOW()),
  (gen_random_uuid(), 'messenger', 'vk', 'VK', 40, true, NOW()),
  (gen_random_uuid(), 'messenger', 'viber', 'Viber', 50, true, NOW()),
  (gen_random_uuid(), 'messenger', 'other', 'Другой', 99, true, NOW())
ON CONFLICT ("group", "code") DO NOTHING;

-- Значения списка «Где используется видео»
INSERT INTO "DictionaryItem" ("id", "group", "code", "nameRu", "sortOrder", "isActive", "updatedAt") VALUES
  (gen_random_uuid(), 'video_usage', 'training', 'Дрессировка', 10, true, NOW()),
  (gen_random_uuid(), 'video_usage', 'nutrition', 'Питание', 20, true, NOW()),
  (gen_random_uuid(), 'video_usage', 'health', 'Здоровье', 30, true, NOW()),
  (gen_random_uuid(), 'video_usage', 'other', 'Другое', 99, true, NOW())
ON CONFLICT ("group", "code") DO NOTHING;
