-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('active', 'blocked', 'pending_deletion', 'deleted');

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('male', 'female');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "displayName" TEXT,
    "firstNameEnc" TEXT,
    "lastNameEnc" TEXT,
    "middleNameEnc" TEXT,
    "birthYear" INTEGER,
    "sex" "Sex",
    "emailEnc" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "emailMasked" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'ru',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Yekaterinburg',
    "regionCode" TEXT,
    "unitsSystem" TEXT NOT NULL DEFAULT 'metric',
    "experienceLevel" TEXT,
    "goals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "UserStatus" NOT NULL DEFAULT 'active',
    "onboardingCompletedAt" TIMESTAMP(3),
    "deletionRequestedAt" TIMESTAMP(3),
    "deletionScheduledAt" TIMESTAMP(3),
    "storageUsedBytes" BIGINT NOT NULL DEFAULT 0,
    "storageQuotaBytes" BIGINT NOT NULL DEFAULT 2147483648,
    "lastActiveAt" TIMESTAMP(3),
    "adminNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSettings" (
    "userId" UUID NOT NULL,
    "activePetId" UUID,
    "theme" TEXT NOT NULL DEFAULT 'system',
    "quietHoursEnabled" BOOLEAN NOT NULL DEFAULT true,
    "quietHoursStart" TEXT NOT NULL DEFAULT '22:00',
    "quietHoursEnd" TEXT NOT NULL DEFAULT '08:00',
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "marketingPushOptIn" BOOLEAN NOT NULL DEFAULT false,
    "analyticsOptIn" BOOLEAN NOT NULL DEFAULT false,
    "crossBorderPushOptIn" BOOLEAN NOT NULL DEFAULT false,
    "biometricLock" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "OtpCode" (
    "id" UUID NOT NULL,
    "targetHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'login',
    "attemptsLeft" INTEGER NOT NULL DEFAULT 5,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "requestIp" TEXT,
    "deviceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "deviceId" UUID,
    "refreshTokenHash" TEXT NOT NULL,
    "familyId" UUID NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecoveryCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "batchId" UUID NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDevice" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "installId" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'android',
    "osVersion" TEXT,
    "appVersion" TEXT,
    "appFlavor" TEXT,
    "model" TEXT,
    "gmsAvailable" BOOLEAN NOT NULL DEFAULT false,
    "rustorePushAvailable" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushToken" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "isValid" BOOLEAN NOT NULL DEFAULT true,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserConsent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "docType" TEXT NOT NULL,
    "docVersion" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "source" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "totpSecret" TEXT,
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "roles" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "accessUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "reason" TEXT,
    "diff" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Region" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "nameRu" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "tickSeasonFrom" INTEGER,
    "tickSeasonTo" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Region_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeatureFlag" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AppVersion" (
    "flavor" TEXT NOT NULL,
    "minVersionCode" INTEGER NOT NULL DEFAULT 1,
    "latestVersionCode" INTEGER NOT NULL DEFAULT 1,
    "latestVersionName" TEXT NOT NULL DEFAULT '0.1.0',
    "storeUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppVersion_pkey" PRIMARY KEY ("flavor")
);

-- CreateTable
CREATE TABLE "FaqItem" (
    "id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "category" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FaqItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicket" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reply" TEXT,
    "repliedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Breed" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "nameRu" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fciGroup" TEXT,
    "sizeClass" TEXT NOT NULL,
    "isMixed" BOOLEAN NOT NULL DEFAULT false,
    "adultWeightMinKg" DECIMAL(6,3),
    "adultWeightMaxKg" DECIMAL(6,3),
    "adultWeightMaleMedian" DECIMAL(6,3),
    "adultWeightFemaleMedian" DECIMAL(6,3),
    "lifeExpectancyYears" INTEGER,
    "energyLevel" INTEGER NOT NULL DEFAULT 3,
    "trainability" INTEGER NOT NULL DEFAULT 3,
    "independence" INTEGER NOT NULL DEFAULT 3,
    "isHunting" BOOLEAN NOT NULL DEFAULT false,
    "descriptionRu" TEXT,
    "curationWave" INTEGER NOT NULL DEFAULT 1,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Breed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreedNorm" (
    "id" UUID NOT NULL,
    "breedId" UUID NOT NULL,
    "sex" "Sex" NOT NULL,
    "ageMonths" INTEGER NOT NULL,
    "p3" DECIMAL(6,3) NOT NULL,
    "p25" DECIMAL(6,3) NOT NULL,
    "p50" DECIMAL(6,3) NOT NULL,
    "p75" DECIMAL(6,3) NOT NULL,
    "p97" DECIMAL(6,3) NOT NULL,

    CONSTRAINT "BreedNorm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreedHealthRisk" (
    "id" UUID NOT NULL,
    "breedId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "problemsRu" TEXT NOT NULL,
    "risksRu" TEXT,
    "adviceRu" TEXT,
    "source" TEXT,
    "vetReviewedBy" TEXT,
    "vetReviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BreedHealthRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreedTrait" (
    "id" UUID NOT NULL,
    "breedId" UUID NOT NULL,
    "traitKey" TEXT NOT NULL,
    "adviceRu" TEXT NOT NULL,
    "linkedSkillCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "BreedTrait_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LifeStageRule" (
    "id" UUID NOT NULL,
    "sizeClass" TEXT NOT NULL,
    "puppyUntilM" INTEGER NOT NULL,
    "seniorFromM" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approvedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LifeStageRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pet" (
    "id" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "breedId" UUID NOT NULL,
    "isMixed" BOOLEAN NOT NULL DEFAULT false,
    "expectedAdultWeightKg" DECIMAL(6,3),
    "birthDate" DATE NOT NULL,
    "birthDateApprox" BOOLEAN NOT NULL DEFAULT false,
    "sex" "Sex" NOT NULL,
    "isNeutered" BOOLEAN NOT NULL DEFAULT false,
    "neuteredAt" DATE,
    "currentWeightKg" DECIMAL(6,3),
    "activityLevel" TEXT NOT NULL DEFAULT 'normal',
    "housingType" TEXT,
    "regionCode" TEXT,
    "chipNumber" TEXT,
    "color" TEXT,
    "lifeStage" TEXT NOT NULL,
    "sizeClass" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "archivedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Pet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PetMember" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "accessUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PetWeightLog" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "measuredAt" DATE NOT NULL,
    "weightKg" DECIMAL(6,3) NOT NULL,
    "bcsScore" INTEGER,
    "note" TEXT,
    "recordedByUserId" UUID,
    "clientUuid" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetWeightLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PetStageHistory" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "fromStage" TEXT,
    "toStage" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetStageHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaccineType" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "nameRu" TEXT NOT NULL,
    "manufacturers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minAgeWeeks" INTEGER NOT NULL,
    "revaccDays" INTEGER,
    "isLegallyRequired" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "VaccineType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaccineProtocolRule" (
    "id" UUID NOT NULL,
    "regionCode" TEXT NOT NULL DEFAULT 'base',
    "vaccineTypeId" UUID NOT NULL,
    "doseNumber" INTEGER NOT NULL,
    "minAgeWeeks" INTEGER NOT NULL,
    "intervalDaysFromPrev" INTEGER,
    "isMandatory" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approvedBy" TEXT,

    CONSTRAINT "VaccineProtocolRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PetVaccination" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "vaccineTypeId" UUID,
    "title" TEXT NOT NULL,
    "doseNumber" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "plannedDate" DATE,
    "performedDate" DATE,
    "productName" TEXT,
    "batchNumber" TEXT,
    "clinicName" TEXT,
    "vetName" TEXT,
    "nextDueDate" DATE,
    "note" TEXT,
    "skipReason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'protocol',
    "recordedByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PetVaccination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParasiteProduct" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "activeIngredient" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "spectrum" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "durationDays" INTEGER NOT NULL,
    "minAgeWeeks" INTEGER NOT NULL DEFAULT 8,
    "weightRanges" JSONB,
    "contraindications" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ParasiteProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PetParasiteTreatment" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "productId" UUID,
    "target" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'planned',
    "plannedDate" DATE,
    "performedDate" DATE,
    "nextDueDate" DATE,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetParasiteTreatment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Medication" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "inn" TEXT,
    "form" TEXT,
    "defaultDoseUnit" TEXT NOT NULL DEFAULT 'tab',
    "dosePerKg" DECIMAL(8,3),
    "rxRequired" BOOLEAN NOT NULL DEFAULT false,
    "instructionsRu" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Medication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedCourse" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "medicationId" UUID,
    "customName" TEXT,
    "doseValue" DECIMAL(8,3) NOT NULL,
    "doseUnit" TEXT NOT NULL,
    "timesLocal" TEXT[],
    "withFood" BOOLEAN NOT NULL DEFAULT false,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "isPrn" BOOLEAN NOT NULL DEFAULT false,
    "isCritical" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'active',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedAdministration" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "actualAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "skipReason" TEXT,
    "recordedByUserId" UUID,

    CONSTRAINT "MedAdministration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VetVisit" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "clinicName" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "visitedAt" TIMESTAMP(3),
    "reason" TEXT,
    "diagnosis" TEXT,
    "prescription" TEXT,
    "cost" DECIMAL(12,2),
    "status" TEXT NOT NULL DEFAULT 'planned',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VetVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VetDocument" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "docType" TEXT NOT NULL DEFAULT 'other',
    "docDate" DATE,
    "clinicName" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VetDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Symptom" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "nameRu" TEXT NOT NULL,
    "bodySystem" TEXT NOT NULL,
    "isRedFlag" BOOLEAN NOT NULL DEFAULT false,
    "baseUrgency" TEXT NOT NULL DEFAULT 'yellow',
    "adviceRu" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Symptom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SymptomCheck" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "petId" UUID,
    "symptomCodes" TEXT[],
    "answers" JSONB,
    "urgency" TEXT NOT NULL,
    "adviceRu" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SymptomCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Clinic" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "phone" TEXT NOT NULL,
    "website" TEXT,
    "workingHours" TEXT,
    "is24h" BOOLEAN NOT NULL DEFAULT false,
    "acceptsEmergency" BOOLEAN NOT NULL DEFAULT true,
    "curationStatus" TEXT NOT NULL DEFAULT 'draft',
    "callVerifiedAt" TIMESTAMP(3),
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserClinic" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT,
    "is24h" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserClinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Skill" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "nameRu" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "difficulty" INTEGER NOT NULL DEFAULT 1,
    "minAgeMonths" INTEGER NOT NULL DEFAULT 2,
    "maxAgeMonths" INTEGER,
    "descriptionRu" TEXT,
    "stepsRu" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "commonMistakesRu" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "videoUrl" TEXT,
    "avgDaysToLearn" INTEGER NOT NULL DEFAULT 7,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingPlan" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "generatedBy" TEXT NOT NULL DEFAULT 'rules_v1',
    "goals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "dailyMinutes" INTEGER NOT NULL DEFAULT 10,
    "snapshotInputs" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingPlanItem" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "targetReps" INTEGER NOT NULL DEFAULT 10,
    "adminNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingPlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PetSkillProgress" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "sessionsCount" INTEGER NOT NULL DEFAULT 0,
    "locations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "learnedAt" TIMESTAMP(3),
    "masteredAt" TIMESTAMP(3),
    "lastPracticeAt" TIMESTAMP(3),

    CONSTRAINT "PetSkillProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingSession" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "skillId" UUID,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "durationMin" INTEGER NOT NULL,
    "successLevel" INTEGER NOT NULL DEFAULT 3,
    "mood" TEXT,
    "locationTag" TEXT,
    "note" TEXT,
    "clientUuid" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingRecommendation" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "authorAdminId" UUID,
    "authorName" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingRecommendation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FoodProduct" (
    "id" UUID NOT NULL,
    "brand" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "flavor" TEXT,
    "foodType" TEXT NOT NULL DEFAULT 'сухой',
    "lifeStage" TEXT NOT NULL,
    "breedSize" TEXT NOT NULL,
    "kcalPer100g" DECIMAL(7,2) NOT NULL,
    "proteinPct" DECIMAL(5,2),
    "fatPct" DECIMAL(5,2),
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FoodProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NutritionPlan" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "foodProductId" UUID,
    "customKcalPer100g" DECIMAL(7,2),
    "rerKcal" INTEGER NOT NULL,
    "merKcal" INTEGER NOT NULL,
    "coefficient" DECIMAL(4,2) NOT NULL,
    "coefficientReason" TEXT NOT NULL,
    "dailyGrams" INTEGER NOT NULL,
    "mealsPerDay" INTEGER NOT NULL,
    "gramsPerMeal" INTEGER NOT NULL,
    "goal" TEXT NOT NULL DEFAULT 'maintain',
    "needsVetConsult" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NutritionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedingLog" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "fedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grams" INTEGER,
    "appetite" TEXT,
    "note" TEXT,

    CONSTRAINT "FeedingLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ForbiddenFood" (
    "id" UUID NOT NULL,
    "nameRu" TEXT NOT NULL,
    "dangerLevel" TEXT NOT NULL,
    "toxicAgent" TEXT,
    "symptomsRu" TEXT,
    "actionRu" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ForbiddenFood_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "nameRu" TEXT NOT NULL,
    "icon" TEXT,
    "colorHex" TEXT,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "petId" UUID,
    "categoryId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'RUB',
    "spentOn" DATE NOT NULL,
    "title" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "durationMin" INTEGER,
    "note" TEXT,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'ru',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "deeplink" TEXT,
    "channelId" TEXT NOT NULL DEFAULT 'system',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "deeplink" TEXT,
    "segment" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "audienceSize" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "deliveredCount" INTEGER NOT NULL DEFAULT 0,
    "openedCount" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserNotification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "campaignId" UUID,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "deeplink" TEXT,
    "channelId" TEXT NOT NULL DEFAULT 'system',
    "pushStatus" TEXT NOT NULL DEFAULT 'pending',
    "pushProvider" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_emailHash_key" ON "User"("emailHash");

-- CreateIndex
CREATE INDEX "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");

-- CreateIndex
CREATE INDEX "OtpCode_targetHash_createdAt_idx" ON "OtpCode"("targetHash", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_refreshTokenHash_key" ON "AuthSession"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "AuthSession_userId_idx" ON "AuthSession"("userId");

-- CreateIndex
CREATE INDEX "AuthSession_familyId_idx" ON "AuthSession"("familyId");

-- CreateIndex
CREATE INDEX "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_userId_installId_key" ON "UserDevice"("userId", "installId");

-- CreateIndex
CREATE UNIQUE INDEX "PushToken_token_key" ON "PushToken"("token");

-- CreateIndex
CREATE INDEX "PushToken_userId_idx" ON "PushToken"("userId");

-- CreateIndex
CREATE INDEX "UserConsent_userId_docType_idx" ON "UserConsent"("userId", "docType");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Region_code_key" ON "Region"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Breed_slug_key" ON "Breed"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "BreedNorm_breedId_sex_ageMonths_key" ON "BreedNorm"("breedId", "sex", "ageMonths");

-- CreateIndex
CREATE INDEX "BreedHealthRisk_breedId_idx" ON "BreedHealthRisk"("breedId");

-- CreateIndex
CREATE UNIQUE INDEX "LifeStageRule_sizeClass_key" ON "LifeStageRule"("sizeClass");

-- CreateIndex
CREATE INDEX "Pet_ownerUserId_idx" ON "Pet"("ownerUserId");

-- CreateIndex
CREATE INDEX "Pet_breedId_idx" ON "Pet"("breedId");

-- CreateIndex
CREATE UNIQUE INDEX "PetMember_petId_userId_key" ON "PetMember"("petId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PetWeightLog_clientUuid_key" ON "PetWeightLog"("clientUuid");

-- CreateIndex
CREATE INDEX "PetWeightLog_petId_measuredAt_idx" ON "PetWeightLog"("petId", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "VaccineType_code_key" ON "VaccineType"("code");

-- CreateIndex
CREATE INDEX "PetVaccination_petId_plannedDate_idx" ON "PetVaccination"("petId", "plannedDate");

-- CreateIndex
CREATE INDEX "MedAdministration_petId_scheduledAt_idx" ON "MedAdministration"("petId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "MedAdministration_courseId_scheduledAt_key" ON "MedAdministration"("courseId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "Symptom_code_key" ON "Symptom"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Skill_code_key" ON "Skill"("code");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingPlanItem_planId_skillId_key" ON "TrainingPlanItem"("planId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "PetSkillProgress_petId_skillId_key" ON "PetSkillProgress"("petId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingSession_clientUuid_key" ON "TrainingSession"("clientUuid");

-- CreateIndex
CREATE INDEX "TrainingSession_petId_startedAt_idx" ON "TrainingSession"("petId", "startedAt");

-- CreateIndex
CREATE INDEX "FoodProduct_brand_idx" ON "FoodProduct"("brand");

-- CreateIndex
CREATE INDEX "NutritionPlan_petId_idx" ON "NutritionPlan"("petId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_code_key" ON "ExpenseCategory"("code");

-- CreateIndex
CREATE INDEX "Expense_userId_spentOn_idx" ON "Expense"("userId", "spentOn");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplate_code_key" ON "NotificationTemplate"("code");

-- CreateIndex
CREATE INDEX "UserNotification_userId_createdAt_idx" ON "UserNotification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UserNotification_campaignId_idx" ON "UserNotification"("campaignId");

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDevice" ADD CONSTRAINT "UserDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushToken" ADD CONSTRAINT "PushToken_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "UserDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserConsent" ADD CONSTRAINT "UserConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreedNorm" ADD CONSTRAINT "BreedNorm_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "Breed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreedHealthRisk" ADD CONSTRAINT "BreedHealthRisk_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "Breed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreedTrait" ADD CONSTRAINT "BreedTrait_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "Breed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "Breed"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetMember" ADD CONSTRAINT "PetMember_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetMember" ADD CONSTRAINT "PetMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetWeightLog" ADD CONSTRAINT "PetWeightLog_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetStageHistory" ADD CONSTRAINT "PetStageHistory_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccineProtocolRule" ADD CONSTRAINT "VaccineProtocolRule_vaccineTypeId_fkey" FOREIGN KEY ("vaccineTypeId") REFERENCES "VaccineType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetVaccination" ADD CONSTRAINT "PetVaccination_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetVaccination" ADD CONSTRAINT "PetVaccination_vaccineTypeId_fkey" FOREIGN KEY ("vaccineTypeId") REFERENCES "VaccineType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetParasiteTreatment" ADD CONSTRAINT "PetParasiteTreatment_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetParasiteTreatment" ADD CONSTRAINT "PetParasiteTreatment_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ParasiteProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedCourse" ADD CONSTRAINT "MedCourse_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedCourse" ADD CONSTRAINT "MedCourse_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedAdministration" ADD CONSTRAINT "MedAdministration_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "MedCourse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VetVisit" ADD CONSTRAINT "VetVisit_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VetDocument" ADD CONSTRAINT "VetDocument_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SymptomCheck" ADD CONSTRAINT "SymptomCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserClinic" ADD CONSTRAINT "UserClinic_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingPlan" ADD CONSTRAINT "TrainingPlan_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingPlanItem" ADD CONSTRAINT "TrainingPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TrainingPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingPlanItem" ADD CONSTRAINT "TrainingPlanItem_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetSkillProgress" ADD CONSTRAINT "PetSkillProgress_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetSkillProgress" ADD CONSTRAINT "PetSkillProgress_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingRecommendation" ADD CONSTRAINT "TrainingRecommendation_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionPlan" ADD CONSTRAINT "NutritionPlan_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionPlan" ADD CONSTRAINT "NutritionPlan_foodProductId_fkey" FOREIGN KEY ("foodProductId") REFERENCES "FoodProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedingLog" ADD CONSTRAINT "FeedingLog_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserNotification" ADD CONSTRAINT "UserNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserNotification" ADD CONSTRAINT "UserNotification_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
