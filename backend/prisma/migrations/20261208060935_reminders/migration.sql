-- AlterTable
ALTER TABLE "MedAdministration" ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PetVaccination" ADD COLUMN     "remindedOffsets" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
