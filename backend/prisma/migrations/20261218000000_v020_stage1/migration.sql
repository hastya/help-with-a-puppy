-- v0.2.0, этап 1. Миграция БД под правки от 18.12.2026.
-- Комментарий для разработчика: файл идёт строго вместе с обновлённым schema.prisma (следующий коммит ветки v0.2.0).
-- Применение: npx prisma migrate deploy (на локальном ПК и затем на облачном сервере — одинаково).
-- Все изменения АДДИТИВНЫЕ, кроме Pet.ownerUserId: колонка стала NULLABLE (питомец без владельца виден только админу).

-- ===== User: основной телефон, аватар, блокировка =====
ALTER TABLE "User"
  ADD COLUMN "phoneMainEnc" TEXT,
  ADD COLUMN "avatarUrl" TEXT,
  ADD COLUMN "blockedAt" TIMESTAMP(3),
  ADD COLUMN "blockedReason" TEXT;

-- ===== UserDevice: «доверенное устройство» (код на почту не запрашивается повторно) =====
ALTER TABLE "UserDevice"
  ADD COLUMN "trustedAt" TIMESTAMP(3),
  ADD COLUMN "trustRevokedAt" TIMESTAMP(3);

-- ===== AuditLog: логирование действий из админки, web и мобильного приложения =====
ALTER TABLE "AuditLog"
  ADD COLUMN "source" TEXT,
  ADD COLUMN "userAgent" TEXT,
  ADD COLUMN "meta" JSONB;
CREATE INDEX "AuditLog_actorType_actorId_idx" ON "AuditLog"("actorType", "actorId");

-- ===== Region: сезон клещей периодом из календаря (MM-DD). Старые поля tickSeasonFrom/To сохранены для совместимости =====
ALTER TABLE "Region"
  ADD COLUMN "seasonStartMd" TEXT,
  ADD COLUMN "seasonEndMd" TEXT;
UPDATE "Region" SET "seasonStartMd" = LPAD("tickSeasonFrom"::text, 2, '0') || '-01' WHERE "tickSeasonFrom" IS NOT NULL;
UPDATE "Region" SET "seasonEndMd" = to_char((make_date(2001, "tickSeasonTo", 1) + interval '1 month - 1 day'), 'MM-DD') WHERE "tickSeasonTo" IS NOT NULL;

-- ===== Pet: владелец необязателен =====
ALTER TABLE "Pet" DROP CONSTRAINT "Pet_ownerUserId_fkey";
ALTER TABLE "Pet" ALTER COLUMN "ownerUserId" DROP NOT NULL;
ALTER TABLE "Pet" ADD COLUMN "ownerChangedAt" TIMESTAMP(3);
-- SET NULL: при удалении пользователя питомец не удаляется автоматически.
-- Правило «удалить пользователя вместе с питомцами» реализуется в сервисе админки (этап 2), а не каскадом БД.
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ===== Skill / TrainingSession / FeedingLog =====
ALTER TABLE "Skill"
  ADD COLUMN "isCustom" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "createdByUserId" UUID,
  ADD COLUMN "videoLinkId" UUID;
ALTER TABLE "TrainingSession"
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'done',
  ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "FeedingLog" ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- ===== NutritionPlan =====
ALTER TABLE "NutritionPlan"
  ADD COLUMN "dietType" TEXT NOT NULL DEFAULT 'kibble',
  ADD COLUMN "treatsKcalPerDay" INTEGER,
  ADD COLUMN "createdBy" TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN "manualOverride" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "note" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ===== Expense: редактирование =====
ALTER TABLE "Expense" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ===== SupportTicket: архив, редактирование, время ответа =====
ALTER TABLE "SupportTicket"
  ADD COLUMN "archivedByUserAt" TIMESTAMP(3),
  ADD COLUMN "repliedAt" TIMESTAMP(3),
  ADD COLUMN "editedAt" TIMESTAMP(3);
CREATE INDEX "SupportTicket_status_idx" ON "SupportTicket"("status");

-- ===== Новые таблицы =====
CREATE TABLE "UserContact" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "messenger" TEXT, "nick" TEXT, "phoneEnc" TEXT, "emailEnc" TEXT, "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UserContact_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "UserContact_userId_idx" ON "UserContact"("userId");
ALTER TABLE "UserContact" ADD CONSTRAINT "UserContact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PetMedia" (
  "id" UUID NOT NULL, "petId" UUID NOT NULL, "kind" TEXT NOT NULL, "fileKey" TEXT NOT NULL, "fileName" TEXT NOT NULL, "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL, "durationSec" INTEGER, "caption" TEXT, "takenOn" DATE, "uploadedByType" TEXT NOT NULL DEFAULT 'admin', "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetMedia_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PetMedia_petId_createdAt_idx" ON "PetMedia"("petId", "createdAt");
ALTER TABLE "PetMedia" ADD CONSTRAINT "PetMedia_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TrainingMedia" (
  "id" UUID NOT NULL, "sessionId" UUID NOT NULL, "kind" TEXT NOT NULL, "fileKey" TEXT NOT NULL, "fileName" TEXT NOT NULL, "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL, "durationSec" INTEGER, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TrainingMedia_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrainingMedia_sessionId_idx" ON "TrainingMedia"("sessionId");
ALTER TABLE "TrainingMedia" ADD CONSTRAINT "TrainingMedia_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NutritionPlanItem" (
  "id" UUID NOT NULL, "planId" UUID NOT NULL, "kind" TEXT NOT NULL, "name" TEXT NOT NULL, "foodProductId" UUID, "gramsPerDay" INTEGER,
  "kcalPer100g" DECIMAL(7,2), "timesPerDay" INTEGER NOT NULL DEFAULT 1, "note" TEXT, "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NutritionPlanItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NutritionPlanItem_planId_idx" ON "NutritionPlanItem"("planId");
ALTER TABLE "NutritionPlanItem" ADD CONSTRAINT "NutritionPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "NutritionPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SupportTicketEvent" (
  "id" UUID NOT NULL, "ticketId" UUID NOT NULL, "actorType" TEXT NOT NULL, "actorId" TEXT, "actorName" TEXT, "action" TEXT NOT NULL,
  "fromStatus" TEXT, "toStatus" TEXT, "text" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportTicketEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportTicketEvent_ticketId_createdAt_idx" ON "SupportTicketEvent"("ticketId", "createdAt");
ALTER TABLE "SupportTicketEvent" ADD CONSTRAINT "SupportTicketEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DictionaryItem" (
  "id" UUID NOT NULL, "group" TEXT NOT NULL, "code" TEXT NOT NULL, "nameRu" TEXT NOT NULL, "nameEn" TEXT, "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DictionaryItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DictionaryItem_group_code_key" ON "DictionaryItem"("group", "code");
CREATE INDEX "DictionaryItem_group_idx" ON "DictionaryItem"("group");

CREATE TABLE "AdminRole" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "nameRu" TEXT NOT NULL, "description" TEXT, "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "isSystem" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdminRole_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdminRole_code_key" ON "AdminRole"("code");

CREATE TABLE "FieldGuide" (
  "id" UUID NOT NULL, "section" TEXT NOT NULL, "fieldKey" TEXT, "titleRu" TEXT NOT NULL, "helpRu" TEXT NOT NULL, "maxLength" INTEGER, "format" TEXT,
  "requiredPermission" TEXT, "sortOrder" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FieldGuide_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FieldGuide_section_idx" ON "FieldGuide"("section");

CREATE TABLE "VideoAccount" (
  "id" UUID NOT NULL, "provider" TEXT NOT NULL, "accountName" TEXT NOT NULL, "accessTokenEnc" TEXT, "status" TEXT NOT NULL DEFAULT 'disconnected',
  "lastSyncAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VideoAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VideoAccount_provider_accountName_key" ON "VideoAccount"("provider", "accountName");

CREATE TABLE "VideoLink" (
  "id" UUID NOT NULL, "provider" TEXT NOT NULL, "url" TEXT NOT NULL, "externalId" TEXT, "embedUrl" TEXT, "title" TEXT NOT NULL, "description" TEXT,
  "usage" TEXT, "accountId" UUID, "isPublished" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VideoLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VideoLink_url_key" ON "VideoLink"("url");
CREATE INDEX "VideoLink_provider_idx" ON "VideoLink"("provider");
ALTER TABLE "VideoLink" ADD CONSTRAINT "VideoLink_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "VideoAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_videoLinkId_fkey" FOREIGN KEY ("videoLinkId") REFERENCES "VideoLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Журнал почты: админ видит отправленные коды. codePlain заполняется ТОЛЬКО если MAIL_LOG_PLAIN_CODES=true (тестовый стенд).
-- ВАЖНО для prod: выключить MAIL_LOG_PLAIN_CODES и ограничить право mail.read.
CREATE TABLE "MailLog" (
  "id" UUID NOT NULL, "toEmailEnc" TEXT NOT NULL, "toEmailMasked" TEXT NOT NULL, "subject" TEXT NOT NULL, "purpose" TEXT NOT NULL DEFAULT 'login',
  "codePlain" TEXT, "status" TEXT NOT NULL DEFAULT 'sent', "error" TEXT, "expiresAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MailLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MailLog_createdAt_idx" ON "MailLog"("createdAt");

CREATE TABLE "OrgProfile" (
  "id" TEXT NOT NULL DEFAULT 'main', "brandName" TEXT, "supportPhone" TEXT, "supportEmail" TEXT, "legalName" TEXT, "inn" TEXT, "ogrn" TEXT, "kpp" TEXT,
  "legalAddress" TEXT, "actualAddress" TEXT, "extra" JSONB, "faviconWebUrl" TEXT, "faviconAppUrl" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrgProfile_pkey" PRIMARY KEY ("id")
);
