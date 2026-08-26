-- CreateEnum
CREATE TYPE "Ruleset" AS ENUM ('DND_5E_2014', 'DND_5E_2024', 'OTHER');

-- CreateEnum
CREATE TYPE "SourceBookType" AS ENUM ('SRD', 'PRIVATE', 'HOMEBREW');

-- CreateEnum
CREATE TYPE "DocumentLanguage" AS ENUM ('AUTO', 'ENGLISH', 'SPANISH', 'ENGLISH_SPANISH');

-- CreateEnum
CREATE TYPE "DocumentProcessingStatus" AS ENUM ('STORED', 'PROCESSING', 'READY', 'FAILED', 'DELETED');

-- CreateEnum
CREATE TYPE "ImportJobType" AS ENUM ('MONSTER_PDF');

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('QUEUED', 'ANALYZING', 'EXTRACTING', 'OCR', 'DETECTING', 'PARSING', 'VALIDATING', 'REVIEW_REQUIRED', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('DETECTED', 'PARSED', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED', 'IMPORTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ConfidenceLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "ExtractionMethod" AS ENUM ('NATIVE', 'OCR', 'HYBRID');

-- CreateEnum
CREATE TYPE "ImportMethod" AS ENUM ('SRD', 'PRIVATE_PDF_NATIVE', 'PRIVATE_PDF_OCR', 'PRIVATE_PDF_HYBRID', 'MANUAL');

-- AlterEnum
ALTER TYPE "SourceType" ADD VALUE 'PRIVATE_PDF';

-- AlterTable
ALTER TABLE "Monster" ADD COLUMN     "lairActions" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "normalizedName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "regionalEffects" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
ADD COLUMN     "spellcasting" JSONB NOT NULL DEFAULT '[]';

-- Backfill the duplicate-detection key for all v0.2 monsters.
UPDATE "Monster"
SET "normalizedName" = TRIM(REGEXP_REPLACE(LOWER("name"), '[^a-z0-9]+', ' ', 'g'));

-- CreateTable
CREATE TABLE "SourceBook" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "shortName" TEXT,
    "publisher" TEXT,
    "ruleset" "Ruleset" NOT NULL,
    "language" "DocumentLanguage",
    "sourceType" "SourceBookType" NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceBook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceDocument" (
    "id" TEXT NOT NULL,
    "sourceBookId" TEXT,
    "title" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "storedFilename" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "pageCount" INTEGER,
    "fileSize" BIGINT,
    "processingStatus" "DocumentProcessingStatus" NOT NULL DEFAULT 'STORED',
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "sourceDocumentId" TEXT NOT NULL,
    "type" "ImportJobType" NOT NULL DEFAULT 'MONSTER_PDF',
    "status" "ImportJobStatus" NOT NULL DEFAULT 'QUEUED',
    "ocrLanguage" "DocumentLanguage" NOT NULL DEFAULT 'AUTO',
    "totalPages" INTEGER NOT NULL DEFAULT 0,
    "processedPages" INTEGER NOT NULL DEFAULT 0,
    "nativePages" INTEGER NOT NULL DEFAULT 0,
    "ocrPages" INTEGER NOT NULL DEFAULT 0,
    "failedPages" INTEGER NOT NULL DEFAULT 0,
    "detectedCandidates" INTEGER NOT NULL DEFAULT 0,
    "validCandidates" INTEGER NOT NULL DEFAULT 0,
    "reviewCandidates" INTEGER NOT NULL DEFAULT 0,
    "failedCandidates" INTEGER NOT NULL DEFAULT 0,
    "importedCandidates" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "extractorVersion" TEXT,
    "parserVersion" TEXT,
    "ocrEngine" TEXT,
    "ocrVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonsterImportCandidate" (
    "id" TEXT NOT NULL,
    "importJobId" TEXT NOT NULL,
    "sourcePageStart" INTEGER NOT NULL,
    "sourcePageEnd" INTEGER NOT NULL,
    "extractionMethod" "ExtractionMethod" NOT NULL,
    "rawText" TEXT NOT NULL,
    "parsedData" JSONB NOT NULL,
    "fieldConfidence" JSONB NOT NULL DEFAULT '{}',
    "confidence" DECIMAL(5,4) NOT NULL,
    "confidenceLevel" "ConfidenceLevel" NOT NULL,
    "status" "CandidateStatus" NOT NULL DEFAULT 'DETECTED',
    "validationErrors" JSONB NOT NULL DEFAULT '[]',
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "duplicateMonsterId" TEXT,
    "importedMonsterId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonsterImportCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonsterSource" (
    "id" TEXT NOT NULL,
    "monsterId" TEXT NOT NULL,
    "sourceBookId" TEXT NOT NULL,
    "sourceDocumentId" TEXT,
    "pageStart" INTEGER,
    "pageEnd" INTEGER,
    "ruleset" "Ruleset" NOT NULL,
    "importMethod" "ImportMethod" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonsterSource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceBook_slug_key" ON "SourceBook"("slug");

-- CreateIndex
CREATE INDEX "SourceBook_title_idx" ON "SourceBook"("title");

-- CreateIndex
CREATE INDEX "SourceBook_ruleset_sourceType_idx" ON "SourceBook"("ruleset", "sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "SourceDocument_sha256_key" ON "SourceDocument"("sha256");

-- CreateIndex
CREATE INDEX "SourceDocument_sourceBookId_idx" ON "SourceDocument"("sourceBookId");

-- CreateIndex
CREATE INDEX "SourceDocument_processingStatus_idx" ON "SourceDocument"("processingStatus");

-- CreateIndex
CREATE INDEX "ImportJob_sourceDocumentId_idx" ON "ImportJob"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "ImportJob_status_idx" ON "ImportJob"("status");

-- CreateIndex
CREATE INDEX "MonsterImportCandidate_importJobId_status_idx" ON "MonsterImportCandidate"("importJobId", "status");

-- CreateIndex
CREATE INDEX "MonsterImportCandidate_confidenceLevel_idx" ON "MonsterImportCandidate"("confidenceLevel");

-- CreateIndex
CREATE INDEX "MonsterImportCandidate_duplicateMonsterId_idx" ON "MonsterImportCandidate"("duplicateMonsterId");

-- CreateIndex
CREATE INDEX "MonsterImportCandidate_importedMonsterId_idx" ON "MonsterImportCandidate"("importedMonsterId");

-- CreateIndex
CREATE INDEX "MonsterSource_monsterId_idx" ON "MonsterSource"("monsterId");

-- CreateIndex
CREATE INDEX "MonsterSource_sourceBookId_idx" ON "MonsterSource"("sourceBookId");

-- CreateIndex
CREATE INDEX "MonsterSource_sourceDocumentId_idx" ON "MonsterSource"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "MonsterSource_ruleset_idx" ON "MonsterSource"("ruleset");

-- CreateIndex
CREATE INDEX "Monster_normalizedName_ruleset_idx" ON "Monster"("normalizedName", "ruleset");

-- AddForeignKey
ALTER TABLE "SourceDocument" ADD CONSTRAINT "SourceDocument_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonsterImportCandidate" ADD CONSTRAINT "MonsterImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonsterImportCandidate" ADD CONSTRAINT "MonsterImportCandidate_duplicateMonsterId_fkey" FOREIGN KEY ("duplicateMonsterId") REFERENCES "Monster"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonsterImportCandidate" ADD CONSTRAINT "MonsterImportCandidate_importedMonsterId_fkey" FOREIGN KEY ("importedMonsterId") REFERENCES "Monster"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonsterSource" ADD CONSTRAINT "MonsterSource_monsterId_fkey" FOREIGN KEY ("monsterId") REFERENCES "Monster"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonsterSource" ADD CONSTRAINT "MonsterSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonsterSource" ADD CONSTRAINT "MonsterSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
