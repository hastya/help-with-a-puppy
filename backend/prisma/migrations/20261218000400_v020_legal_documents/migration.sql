-- v0.2.0 этап 4.2: юридические документы (terms | privacy) и версии PDF
CREATE TABLE "LegalDocument" (
  "id" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "titleRu" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LegalDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LegalDocument_type_key" ON "LegalDocument"("type");

CREATE TABLE "LegalDocumentVersion" (
  "id" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "versionLabel" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "fileKey" TEXT,
  "fileName" TEXT,
  "sizeBytes" INTEGER,
  "sha256" TEXT,
  "changeNote" TEXT,
  "createdByEmail" TEXT,
  "publishedByEmail" TEXT,
  "publishedAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LegalDocumentVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LegalDocumentVersion_documentId_versionLabel_key" ON "LegalDocumentVersion"("documentId", "versionLabel");
CREATE INDEX "LegalDocumentVersion_documentId_status_idx" ON "LegalDocumentVersion"("documentId", "status");
ALTER TABLE "LegalDocumentVersion" ADD CONSTRAINT "LegalDocumentVersion_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "LegalDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Версия-заглушка 1.0 без PDF: на неё ссылаются все уже записанные согласия (UserConsent.docVersion = '1.0')
INSERT INTO "LegalDocument" ("id", "type", "titleRu", "updatedAt") VALUES
  (gen_random_uuid(), 'terms', 'Пользовательское соглашение (оферта)', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'privacy', 'Политика конфиденциальности и обработка ПДн', CURRENT_TIMESTAMP);
INSERT INTO "LegalDocumentVersion" ("id", "documentId", "versionLabel", "status", "changeNote", "publishedAt", "updatedAt")
  SELECT gen_random_uuid(), d."id", '1.0', 'published', 'Начальная версия без PDF', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "LegalDocument" d;
