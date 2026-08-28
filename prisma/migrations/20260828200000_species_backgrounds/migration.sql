ALTER TYPE "ImportJobType" ADD VALUE 'SPECIES_PDF';
ALTER TYPE "ImportJobType" ADD VALUE 'BACKGROUND_PDF';

CREATE TYPE "SpeciesSize" AS ENUM ('TINY', 'SMALL', 'MEDIUM', 'LARGE', 'HUGE', 'GARGANTUAN');
CREATE TYPE "SpeciesVariantType" AS ENUM ('SUBRACE', 'VARIANT', 'LINEAGE', 'OTHER');
CREATE TYPE "BackgroundCharacteristicType" AS ENUM ('PERSONALITY_TRAIT', 'IDEAL', 'BOND', 'FLAW', 'OTHER');

ALTER TABLE "ImportJob"
  ADD COLUMN "detectedSpecies" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "detectedVariants" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "detectedBackgrounds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "characteristicTables" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "Species" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "description" TEXT,
  "sourceEntityTerm" TEXT,
  "size" "SpeciesSize",
  "sizeOptions" "SpeciesSize"[] NOT NULL DEFAULT ARRAY[]::"SpeciesSize"[],
  "sizeSourceText" TEXT,
  "speed" TEXT,
  "walkSpeed" INTEGER,
  "flySpeed" INTEGER,
  "swimSpeed" INTEGER,
  "climbSpeed" INTEGER,
  "creatureType" TEXT,
  "typicalAlignment" TEXT,
  "ageDescription" TEXT,
  "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "languageChoiceCount" INTEGER,
  "languageChoiceDescription" TEXT,
  "abilityScoreBonuses" JSONB NOT NULL DEFAULT '[]',
  "abilityScoreSourceText" TEXT,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Species_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Species_speed_check" CHECK (
    ("walkSpeed" IS NULL OR "walkSpeed" >= 0) AND
    ("flySpeed" IS NULL OR "flySpeed" >= 0) AND
    ("swimSpeed" IS NULL OR "swimSpeed" >= 0) AND
    ("climbSpeed" IS NULL OR "climbSpeed" >= 0)
  ),
  CONSTRAINT "Species_language_choice_check" CHECK ("languageChoiceCount" IS NULL OR "languageChoiceCount" >= 0)
);

CREATE TABLE "SpeciesTrait" (
  "id" TEXT NOT NULL,
  "speciesId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SpeciesTrait_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpeciesVariant" (
  "id" TEXT NOT NULL,
  "speciesId" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "variantType" "SpeciesVariantType" NOT NULL DEFAULT 'OTHER',
  "sourceEntityTerm" TEXT,
  "description" TEXT,
  "abilityScoreBonuses" JSONB NOT NULL DEFAULT '[]',
  "abilityScoreSourceText" TEXT,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SpeciesVariant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpeciesVariantTrait" (
  "id" TEXT NOT NULL,
  "speciesVariantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SpeciesVariantTrait_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Background" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "description" TEXT,
  "skillProficiencies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "toolProficiencies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "languageChoiceCount" INTEGER,
  "languageChoiceDescription" TEXT,
  "equipmentDescription" TEXT,
  "equipmentEntries" JSONB NOT NULL DEFAULT '[]',
  "startingGold" TEXT,
  "abilityScoreOptions" JSONB NOT NULL DEFAULT '[]',
  "originFeatId" TEXT,
  "originFeatText" TEXT,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Background_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Background_language_choice_check" CHECK ("languageChoiceCount" IS NULL OR "languageChoiceCount" >= 0)
);

CREATE TABLE "BackgroundFeature" (
  "id" TEXT NOT NULL,
  "backgroundId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BackgroundFeature_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BackgroundCharacteristicTable" (
  "id" TEXT NOT NULL,
  "backgroundId" TEXT NOT NULL,
  "type" "BackgroundCharacteristicType" NOT NULL,
  "title" TEXT NOT NULL,
  "dieExpression" TEXT,
  "entries" JSONB NOT NULL DEFAULT '[]',
  "order" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BackgroundCharacteristicTable_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpeciesImportCandidate" (
  "id" TEXT NOT NULL,
  "importJobId" TEXT NOT NULL,
  "candidateKind" TEXT NOT NULL,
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
  "duplicateSpeciesId" TEXT,
  "duplicateVariantId" TEXT,
  "matchedParentSpeciesId" TEXT,
  "importedSpeciesId" TEXT,
  "importedVariantId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SpeciesImportCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BackgroundImportCandidate" (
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
  "duplicateBackgroundId" TEXT,
  "importedBackgroundId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BackgroundImportCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpeciesSource" (
  "id" TEXT NOT NULL,
  "speciesId" TEXT NOT NULL,
  "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL,
  "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpeciesSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpeciesVariantSource" (
  "id" TEXT NOT NULL,
  "speciesVariantId" TEXT NOT NULL,
  "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL,
  "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpeciesVariantSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BackgroundSource" (
  "id" TEXT NOT NULL,
  "backgroundId" TEXT NOT NULL,
  "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL,
  "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackgroundSource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Species_slug_key" ON "Species"("slug");
CREATE INDEX "Species_name_idx" ON "Species"("name");
CREATE INDEX "Species_ruleset_idx" ON "Species"("ruleset");
CREATE INDEX "Species_size_idx" ON "Species"("size");
CREATE INDEX "Species_normalizedName_ruleset_idx" ON "Species"("normalizedName", "ruleset");
CREATE UNIQUE INDEX "SpeciesTrait_speciesId_order_key" ON "SpeciesTrait"("speciesId", "order");
CREATE INDEX "SpeciesTrait_speciesId_idx" ON "SpeciesTrait"("speciesId");
CREATE INDEX "SpeciesTrait_sourceDocumentId_idx" ON "SpeciesTrait"("sourceDocumentId");
CREATE UNIQUE INDEX "SpeciesVariant_slug_key" ON "SpeciesVariant"("slug");
CREATE INDEX "SpeciesVariant_speciesId_idx" ON "SpeciesVariant"("speciesId");
CREATE INDEX "SpeciesVariant_name_idx" ON "SpeciesVariant"("name");
CREATE INDEX "SpeciesVariant_ruleset_idx" ON "SpeciesVariant"("ruleset");
CREATE INDEX "SpeciesVariant_speciesId_normalizedName_ruleset_idx" ON "SpeciesVariant"("speciesId", "normalizedName", "ruleset");
CREATE UNIQUE INDEX "SpeciesVariantTrait_speciesVariantId_order_key" ON "SpeciesVariantTrait"("speciesVariantId", "order");
CREATE INDEX "SpeciesVariantTrait_speciesVariantId_idx" ON "SpeciesVariantTrait"("speciesVariantId");
CREATE INDEX "SpeciesVariantTrait_sourceDocumentId_idx" ON "SpeciesVariantTrait"("sourceDocumentId");
CREATE UNIQUE INDEX "Background_slug_key" ON "Background"("slug");
CREATE INDEX "Background_name_idx" ON "Background"("name");
CREATE INDEX "Background_ruleset_idx" ON "Background"("ruleset");
CREATE INDEX "Background_normalizedName_ruleset_idx" ON "Background"("normalizedName", "ruleset");
CREATE INDEX "Background_originFeatId_idx" ON "Background"("originFeatId");
CREATE UNIQUE INDEX "BackgroundFeature_backgroundId_order_key" ON "BackgroundFeature"("backgroundId", "order");
CREATE INDEX "BackgroundFeature_backgroundId_idx" ON "BackgroundFeature"("backgroundId");
CREATE INDEX "BackgroundFeature_sourceDocumentId_idx" ON "BackgroundFeature"("sourceDocumentId");
CREATE UNIQUE INDEX "BackgroundCharacteristicTable_backgroundId_order_key" ON "BackgroundCharacteristicTable"("backgroundId", "order");
CREATE INDEX "BackgroundCharacteristicTable_backgroundId_idx" ON "BackgroundCharacteristicTable"("backgroundId");
CREATE INDEX "BackgroundCharacteristicTable_type_idx" ON "BackgroundCharacteristicTable"("type");
CREATE INDEX "SpeciesImportCandidate_importJobId_status_idx" ON "SpeciesImportCandidate"("importJobId", "status");
CREATE INDEX "SpeciesImportCandidate_candidateKind_idx" ON "SpeciesImportCandidate"("candidateKind");
CREATE INDEX "SpeciesImportCandidate_confidenceLevel_idx" ON "SpeciesImportCandidate"("confidenceLevel");
CREATE INDEX "SpeciesImportCandidate_duplicateSpeciesId_idx" ON "SpeciesImportCandidate"("duplicateSpeciesId");
CREATE INDEX "SpeciesImportCandidate_duplicateVariantId_idx" ON "SpeciesImportCandidate"("duplicateVariantId");
CREATE INDEX "SpeciesImportCandidate_matchedParentSpeciesId_idx" ON "SpeciesImportCandidate"("matchedParentSpeciesId");
CREATE INDEX "BackgroundImportCandidate_importJobId_status_idx" ON "BackgroundImportCandidate"("importJobId", "status");
CREATE INDEX "BackgroundImportCandidate_confidenceLevel_idx" ON "BackgroundImportCandidate"("confidenceLevel");
CREATE INDEX "BackgroundImportCandidate_duplicateBackgroundId_idx" ON "BackgroundImportCandidate"("duplicateBackgroundId");
CREATE INDEX "BackgroundImportCandidate_importedBackgroundId_idx" ON "BackgroundImportCandidate"("importedBackgroundId");
CREATE INDEX "SpeciesSource_speciesId_idx" ON "SpeciesSource"("speciesId");
CREATE INDEX "SpeciesSource_sourceBookId_idx" ON "SpeciesSource"("sourceBookId");
CREATE INDEX "SpeciesSource_sourceDocumentId_idx" ON "SpeciesSource"("sourceDocumentId");
CREATE INDEX "SpeciesSource_ruleset_idx" ON "SpeciesSource"("ruleset");
CREATE INDEX "SpeciesVariantSource_speciesVariantId_idx" ON "SpeciesVariantSource"("speciesVariantId");
CREATE INDEX "SpeciesVariantSource_sourceBookId_idx" ON "SpeciesVariantSource"("sourceBookId");
CREATE INDEX "SpeciesVariantSource_sourceDocumentId_idx" ON "SpeciesVariantSource"("sourceDocumentId");
CREATE INDEX "SpeciesVariantSource_ruleset_idx" ON "SpeciesVariantSource"("ruleset");
CREATE INDEX "BackgroundSource_backgroundId_idx" ON "BackgroundSource"("backgroundId");
CREATE INDEX "BackgroundSource_sourceBookId_idx" ON "BackgroundSource"("sourceBookId");
CREATE INDEX "BackgroundSource_sourceDocumentId_idx" ON "BackgroundSource"("sourceDocumentId");
CREATE INDEX "BackgroundSource_ruleset_idx" ON "BackgroundSource"("ruleset");

ALTER TABLE "SpeciesTrait" ADD CONSTRAINT "SpeciesTrait_speciesId_fkey" FOREIGN KEY ("speciesId") REFERENCES "Species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpeciesTrait" ADD CONSTRAINT "SpeciesTrait_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesVariant" ADD CONSTRAINT "SpeciesVariant_speciesId_fkey" FOREIGN KEY ("speciesId") REFERENCES "Species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpeciesVariantTrait" ADD CONSTRAINT "SpeciesVariantTrait_speciesVariantId_fkey" FOREIGN KEY ("speciesVariantId") REFERENCES "SpeciesVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpeciesVariantTrait" ADD CONSTRAINT "SpeciesVariantTrait_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Background" ADD CONSTRAINT "Background_originFeatId_fkey" FOREIGN KEY ("originFeatId") REFERENCES "Feat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BackgroundFeature" ADD CONSTRAINT "BackgroundFeature_backgroundId_fkey" FOREIGN KEY ("backgroundId") REFERENCES "Background"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BackgroundFeature" ADD CONSTRAINT "BackgroundFeature_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BackgroundCharacteristicTable" ADD CONSTRAINT "BackgroundCharacteristicTable_backgroundId_fkey" FOREIGN KEY ("backgroundId") REFERENCES "Background"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpeciesImportCandidate" ADD CONSTRAINT "SpeciesImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpeciesImportCandidate" ADD CONSTRAINT "SpeciesImportCandidate_duplicateSpeciesId_fkey" FOREIGN KEY ("duplicateSpeciesId") REFERENCES "Species"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesImportCandidate" ADD CONSTRAINT "SpeciesImportCandidate_duplicateVariantId_fkey" FOREIGN KEY ("duplicateVariantId") REFERENCES "SpeciesVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesImportCandidate" ADD CONSTRAINT "SpeciesImportCandidate_matchedParentSpeciesId_fkey" FOREIGN KEY ("matchedParentSpeciesId") REFERENCES "Species"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesImportCandidate" ADD CONSTRAINT "SpeciesImportCandidate_importedSpeciesId_fkey" FOREIGN KEY ("importedSpeciesId") REFERENCES "Species"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesImportCandidate" ADD CONSTRAINT "SpeciesImportCandidate_importedVariantId_fkey" FOREIGN KEY ("importedVariantId") REFERENCES "SpeciesVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BackgroundImportCandidate" ADD CONSTRAINT "BackgroundImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BackgroundImportCandidate" ADD CONSTRAINT "BackgroundImportCandidate_duplicateBackgroundId_fkey" FOREIGN KEY ("duplicateBackgroundId") REFERENCES "Background"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BackgroundImportCandidate" ADD CONSTRAINT "BackgroundImportCandidate_importedBackgroundId_fkey" FOREIGN KEY ("importedBackgroundId") REFERENCES "Background"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesSource" ADD CONSTRAINT "SpeciesSource_speciesId_fkey" FOREIGN KEY ("speciesId") REFERENCES "Species"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpeciesSource" ADD CONSTRAINT "SpeciesSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpeciesSource" ADD CONSTRAINT "SpeciesSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpeciesVariantSource" ADD CONSTRAINT "SpeciesVariantSource_speciesVariantId_fkey" FOREIGN KEY ("speciesVariantId") REFERENCES "SpeciesVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpeciesVariantSource" ADD CONSTRAINT "SpeciesVariantSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpeciesVariantSource" ADD CONSTRAINT "SpeciesVariantSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BackgroundSource" ADD CONSTRAINT "BackgroundSource_backgroundId_fkey" FOREIGN KEY ("backgroundId") REFERENCES "Background"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BackgroundSource" ADD CONSTRAINT "BackgroundSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BackgroundSource" ADD CONSTRAINT "BackgroundSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
