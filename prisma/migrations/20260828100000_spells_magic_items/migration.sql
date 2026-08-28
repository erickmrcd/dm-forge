-- Extend the existing document-import job discriminator without changing old jobs.
ALTER TYPE "ImportJobType" ADD VALUE 'SPELL_PDF';
ALTER TYPE "ImportJobType" ADD VALUE 'MAGIC_ITEM_PDF';

CREATE TYPE "SpellSchool" AS ENUM (
  'ABJURATION', 'CONJURATION', 'DIVINATION', 'ENCHANTMENT',
  'EVOCATION', 'ILLUSION', 'NECROMANCY', 'TRANSMUTATION'
);

CREATE TYPE "MagicItemCategory" AS ENUM (
  'ARMOR', 'POTION', 'RING', 'ROD', 'SCROLL', 'STAFF', 'WAND',
  'WEAPON', 'WONDROUS_ITEM', 'OTHER'
);

CREATE TYPE "MagicItemRarity" AS ENUM (
  'COMMON', 'UNCOMMON', 'RARE', 'VERY_RARE', 'LEGENDARY',
  'ARTIFACT', 'VARIES', 'UNKNOWN'
);

ALTER TABLE "MonsterImportCandidate" ADD COLUMN "parserVersion" TEXT;

CREATE TABLE "Spell" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "school" "SpellSchool" NOT NULL,
  "castingTime" TEXT NOT NULL,
  "range" TEXT NOT NULL,
  "verbal" BOOLEAN NOT NULL DEFAULT false,
  "somatic" BOOLEAN NOT NULL DEFAULT false,
  "material" BOOLEAN NOT NULL DEFAULT false,
  "materialDescription" TEXT,
  "componentSourceText" TEXT,
  "duration" TEXT NOT NULL,
  "concentration" BOOLEAN NOT NULL DEFAULT false,
  "ritual" BOOLEAN NOT NULL DEFAULT false,
  "description" TEXT NOT NULL,
  "higherLevels" TEXT,
  "classNames" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Spell_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpellImportCandidate" (
  "id" TEXT NOT NULL,
  "importJobId" TEXT NOT NULL,
  "sourcePageStart" INTEGER NOT NULL,
  "sourcePageEnd" INTEGER NOT NULL,
  "extractionMethod" "ExtractionMethod" NOT NULL,
  "rawText" TEXT NOT NULL,
  "sourceFragments" JSONB NOT NULL DEFAULT '[]',
  "parsedData" JSONB NOT NULL,
  "fieldConfidence" JSONB NOT NULL DEFAULT '{}',
  "confidence" DECIMAL(5,4) NOT NULL,
  "confidenceLevel" "ConfidenceLevel" NOT NULL,
  "continuationConfidence" DECIMAL(5,4),
  "status" "CandidateStatus" NOT NULL DEFAULT 'DETECTED',
  "validationErrors" JSONB NOT NULL DEFAULT '[]',
  "warnings" JSONB NOT NULL DEFAULT '[]',
  "parserVersion" TEXT,
  "duplicateSpellId" TEXT,
  "importedSpellId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SpellImportCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpellSource" (
  "id" TEXT NOT NULL,
  "spellId" TEXT NOT NULL,
  "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL,
  "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpellSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MagicItem" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "category" "MagicItemCategory" NOT NULL,
  "rarity" "MagicItemRarity" NOT NULL,
  "requiresAttunement" BOOLEAN NOT NULL DEFAULT false,
  "attunementRequirements" TEXT,
  "description" TEXT NOT NULL,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MagicItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MagicItemImportCandidate" (
  "id" TEXT NOT NULL,
  "importJobId" TEXT NOT NULL,
  "sourcePageStart" INTEGER NOT NULL,
  "sourcePageEnd" INTEGER NOT NULL,
  "extractionMethod" "ExtractionMethod" NOT NULL,
  "rawText" TEXT NOT NULL,
  "sourceFragments" JSONB NOT NULL DEFAULT '[]',
  "parsedData" JSONB NOT NULL,
  "fieldConfidence" JSONB NOT NULL DEFAULT '{}',
  "confidence" DECIMAL(5,4) NOT NULL,
  "confidenceLevel" "ConfidenceLevel" NOT NULL,
  "continuationConfidence" DECIMAL(5,4),
  "status" "CandidateStatus" NOT NULL DEFAULT 'DETECTED',
  "validationErrors" JSONB NOT NULL DEFAULT '[]',
  "warnings" JSONB NOT NULL DEFAULT '[]',
  "parserVersion" TEXT,
  "duplicateMagicItemId" TEXT,
  "importedMagicItemId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MagicItemImportCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MagicItemSource" (
  "id" TEXT NOT NULL,
  "magicItemId" TEXT NOT NULL,
  "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL,
  "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MagicItemSource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Spell_slug_key" ON "Spell"("slug");
CREATE INDEX "Spell_name_idx" ON "Spell"("name");
CREATE INDEX "Spell_level_idx" ON "Spell"("level");
CREATE INDEX "Spell_school_idx" ON "Spell"("school");
CREATE INDEX "Spell_ruleset_idx" ON "Spell"("ruleset");
CREATE INDEX "Spell_normalizedName_ruleset_idx" ON "Spell"("normalizedName", "ruleset");
CREATE INDEX "SpellImportCandidate_importJobId_status_idx" ON "SpellImportCandidate"("importJobId", "status");
CREATE INDEX "SpellImportCandidate_confidenceLevel_idx" ON "SpellImportCandidate"("confidenceLevel");
CREATE INDEX "SpellImportCandidate_duplicateSpellId_idx" ON "SpellImportCandidate"("duplicateSpellId");
CREATE INDEX "SpellImportCandidate_importedSpellId_idx" ON "SpellImportCandidate"("importedSpellId");
CREATE INDEX "SpellSource_spellId_idx" ON "SpellSource"("spellId");
CREATE INDEX "SpellSource_sourceBookId_idx" ON "SpellSource"("sourceBookId");
CREATE INDEX "SpellSource_sourceDocumentId_idx" ON "SpellSource"("sourceDocumentId");
CREATE INDEX "SpellSource_ruleset_idx" ON "SpellSource"("ruleset");

CREATE UNIQUE INDEX "MagicItem_slug_key" ON "MagicItem"("slug");
CREATE INDEX "MagicItem_name_idx" ON "MagicItem"("name");
CREATE INDEX "MagicItem_category_idx" ON "MagicItem"("category");
CREATE INDEX "MagicItem_rarity_idx" ON "MagicItem"("rarity");
CREATE INDEX "MagicItem_ruleset_idx" ON "MagicItem"("ruleset");
CREATE INDEX "MagicItem_normalizedName_ruleset_idx" ON "MagicItem"("normalizedName", "ruleset");
CREATE INDEX "MagicItemImportCandidate_importJobId_status_idx" ON "MagicItemImportCandidate"("importJobId", "status");
CREATE INDEX "MagicItemImportCandidate_confidenceLevel_idx" ON "MagicItemImportCandidate"("confidenceLevel");
CREATE INDEX "MagicItemImportCandidate_duplicateMagicItemId_idx" ON "MagicItemImportCandidate"("duplicateMagicItemId");
CREATE INDEX "MagicItemImportCandidate_importedMagicItemId_idx" ON "MagicItemImportCandidate"("importedMagicItemId");
CREATE INDEX "MagicItemSource_magicItemId_idx" ON "MagicItemSource"("magicItemId");
CREATE INDEX "MagicItemSource_sourceBookId_idx" ON "MagicItemSource"("sourceBookId");
CREATE INDEX "MagicItemSource_sourceDocumentId_idx" ON "MagicItemSource"("sourceDocumentId");
CREATE INDEX "MagicItemSource_ruleset_idx" ON "MagicItemSource"("ruleset");

ALTER TABLE "SpellImportCandidate" ADD CONSTRAINT "SpellImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpellImportCandidate" ADD CONSTRAINT "SpellImportCandidate_duplicateSpellId_fkey" FOREIGN KEY ("duplicateSpellId") REFERENCES "Spell"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpellImportCandidate" ADD CONSTRAINT "SpellImportCandidate_importedSpellId_fkey" FOREIGN KEY ("importedSpellId") REFERENCES "Spell"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpellSource" ADD CONSTRAINT "SpellSource_spellId_fkey" FOREIGN KEY ("spellId") REFERENCES "Spell"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpellSource" ADD CONSTRAINT "SpellSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpellSource" ADD CONSTRAINT "SpellSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MagicItemImportCandidate" ADD CONSTRAINT "MagicItemImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MagicItemImportCandidate" ADD CONSTRAINT "MagicItemImportCandidate_duplicateMagicItemId_fkey" FOREIGN KEY ("duplicateMagicItemId") REFERENCES "MagicItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MagicItemImportCandidate" ADD CONSTRAINT "MagicItemImportCandidate_importedMagicItemId_fkey" FOREIGN KEY ("importedMagicItemId") REFERENCES "MagicItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MagicItemSource" ADD CONSTRAINT "MagicItemSource_magicItemId_fkey" FOREIGN KEY ("magicItemId") REFERENCES "MagicItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MagicItemSource" ADD CONSTRAINT "MagicItemSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MagicItemSource" ADD CONSTRAINT "MagicItemSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
