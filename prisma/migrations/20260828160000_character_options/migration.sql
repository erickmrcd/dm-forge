ALTER TYPE "ImportJobType" ADD VALUE 'CHARACTER_CLASS_PDF';
ALTER TYPE "ImportJobType" ADD VALUE 'FEAT_PDF';

ALTER TABLE "ImportJob"
  ADD COLUMN "detectedClasses" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "detectedSubclasses" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "detectedFeatures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "progressionRows" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "warningCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "Class" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "description" TEXT,
  "hitDie" INTEGER NOT NULL,
  "hitDieSourceText" TEXT,
  "primaryAbilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "savingThrowProficiencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "armorProficiencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "weaponProficiencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "toolProficiencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "skillChoices" JSONB NOT NULL DEFAULT '{}',
  "startingEquipment" JSONB NOT NULL DEFAULT '[]',
  "startingGold" TEXT,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Class_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClassProgressionLevel" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "proficiencyBonus" INTEGER,
  "featureNames" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "progressionData" JSONB NOT NULL DEFAULT '{}',
  "sourceDocumentId" TEXT,
  "sourcePage" INTEGER,
  "tableConfidence" DECIMAL(5,4),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassProgressionLevel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClassFeature" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "description" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassFeature_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Subclass" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "description" TEXT,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Subclass_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubclassFeature" (
  "id" TEXT NOT NULL,
  "subclassId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "description" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "sourceDocumentId" TEXT,
  "pageStart" INTEGER,
  "pageEnd" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubclassFeature_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Feat" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "prerequisiteText" TEXT,
  "repeatable" BOOLEAN,
  "sourceType" "SourceType" NOT NULL DEFAULT 'PRIVATE_PDF',
  "sourceReference" TEXT NOT NULL DEFAULT '',
  "ruleset" "Ruleset" NOT NULL DEFAULT 'DND_5E_2014',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Feat_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClassImportCandidate" (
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
  "duplicateClassId" TEXT,
  "duplicateSubclassId" TEXT,
  "matchedParentClassId" TEXT,
  "importedClassId" TEXT,
  "importedSubclassId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassImportCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FeatImportCandidate" (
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
  "duplicateFeatId" TEXT,
  "importedFeatId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeatImportCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClassSource" (
  "id" TEXT NOT NULL, "classId" TEXT NOT NULL, "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT, "pageStart" INTEGER, "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL, "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClassSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubclassSource" (
  "id" TEXT NOT NULL, "subclassId" TEXT NOT NULL, "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT, "pageStart" INTEGER, "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL, "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubclassSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FeatSource" (
  "id" TEXT NOT NULL, "featId" TEXT NOT NULL, "sourceBookId" TEXT NOT NULL,
  "sourceDocumentId" TEXT, "pageStart" INTEGER, "pageEnd" INTEGER,
  "ruleset" "Ruleset" NOT NULL, "importMethod" "ImportMethod" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeatSource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Class_slug_key" ON "Class"("slug");
CREATE INDEX "Class_name_idx" ON "Class"("name");
CREATE INDEX "Class_ruleset_idx" ON "Class"("ruleset");
CREATE INDEX "Class_normalizedName_ruleset_idx" ON "Class"("normalizedName", "ruleset");
CREATE UNIQUE INDEX "ClassProgressionLevel_classId_level_key" ON "ClassProgressionLevel"("classId", "level");
CREATE INDEX "ClassProgressionLevel_classId_level_idx" ON "ClassProgressionLevel"("classId", "level");
CREATE UNIQUE INDEX "ClassFeature_classId_order_key" ON "ClassFeature"("classId", "order");
CREATE INDEX "ClassFeature_classId_level_idx" ON "ClassFeature"("classId", "level");
CREATE INDEX "ClassFeature_sourceDocumentId_idx" ON "ClassFeature"("sourceDocumentId");
CREATE UNIQUE INDEX "Subclass_slug_key" ON "Subclass"("slug");
CREATE UNIQUE INDEX "Subclass_classId_normalizedName_ruleset_key" ON "Subclass"("classId", "normalizedName", "ruleset");
CREATE INDEX "Subclass_name_idx" ON "Subclass"("name");
CREATE INDEX "Subclass_classId_idx" ON "Subclass"("classId");
CREATE INDEX "Subclass_ruleset_idx" ON "Subclass"("ruleset");
CREATE UNIQUE INDEX "SubclassFeature_subclassId_order_key" ON "SubclassFeature"("subclassId", "order");
CREATE INDEX "SubclassFeature_subclassId_level_idx" ON "SubclassFeature"("subclassId", "level");
CREATE INDEX "SubclassFeature_sourceDocumentId_idx" ON "SubclassFeature"("sourceDocumentId");
CREATE UNIQUE INDEX "Feat_slug_key" ON "Feat"("slug");
CREATE INDEX "Feat_name_idx" ON "Feat"("name");
CREATE INDEX "Feat_ruleset_idx" ON "Feat"("ruleset");
CREATE INDEX "Feat_normalizedName_ruleset_idx" ON "Feat"("normalizedName", "ruleset");
CREATE INDEX "ClassImportCandidate_importJobId_status_idx" ON "ClassImportCandidate"("importJobId", "status");
CREATE INDEX "ClassImportCandidate_candidateKind_idx" ON "ClassImportCandidate"("candidateKind");
CREATE INDEX "ClassImportCandidate_confidenceLevel_idx" ON "ClassImportCandidate"("confidenceLevel");
CREATE INDEX "ClassImportCandidate_duplicateClassId_idx" ON "ClassImportCandidate"("duplicateClassId");
CREATE INDEX "ClassImportCandidate_duplicateSubclassId_idx" ON "ClassImportCandidate"("duplicateSubclassId");
CREATE INDEX "ClassImportCandidate_matchedParentClassId_idx" ON "ClassImportCandidate"("matchedParentClassId");
CREATE INDEX "FeatImportCandidate_importJobId_status_idx" ON "FeatImportCandidate"("importJobId", "status");
CREATE INDEX "FeatImportCandidate_confidenceLevel_idx" ON "FeatImportCandidate"("confidenceLevel");
CREATE INDEX "FeatImportCandidate_duplicateFeatId_idx" ON "FeatImportCandidate"("duplicateFeatId");
CREATE INDEX "FeatImportCandidate_importedFeatId_idx" ON "FeatImportCandidate"("importedFeatId");

CREATE INDEX "ClassSource_classId_idx" ON "ClassSource"("classId");
CREATE INDEX "ClassSource_sourceBookId_idx" ON "ClassSource"("sourceBookId");
CREATE INDEX "ClassSource_sourceDocumentId_idx" ON "ClassSource"("sourceDocumentId");
CREATE INDEX "ClassSource_ruleset_idx" ON "ClassSource"("ruleset");
CREATE INDEX "SubclassSource_subclassId_idx" ON "SubclassSource"("subclassId");
CREATE INDEX "SubclassSource_sourceBookId_idx" ON "SubclassSource"("sourceBookId");
CREATE INDEX "SubclassSource_sourceDocumentId_idx" ON "SubclassSource"("sourceDocumentId");
CREATE INDEX "SubclassSource_ruleset_idx" ON "SubclassSource"("ruleset");
CREATE INDEX "FeatSource_featId_idx" ON "FeatSource"("featId");
CREATE INDEX "FeatSource_sourceBookId_idx" ON "FeatSource"("sourceBookId");
CREATE INDEX "FeatSource_sourceDocumentId_idx" ON "FeatSource"("sourceDocumentId");
CREATE INDEX "FeatSource_ruleset_idx" ON "FeatSource"("ruleset");

ALTER TABLE "ClassProgressionLevel" ADD CONSTRAINT "ClassProgressionLevel_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClassFeature" ADD CONSTRAINT "ClassFeature_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClassFeature" ADD CONSTRAINT "ClassFeature_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Subclass" ADD CONSTRAINT "Subclass_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubclassFeature" ADD CONSTRAINT "SubclassFeature_subclassId_fkey" FOREIGN KEY ("subclassId") REFERENCES "Subclass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubclassFeature" ADD CONSTRAINT "SubclassFeature_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassImportCandidate" ADD CONSTRAINT "ClassImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClassImportCandidate" ADD CONSTRAINT "ClassImportCandidate_duplicateClassId_fkey" FOREIGN KEY ("duplicateClassId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassImportCandidate" ADD CONSTRAINT "ClassImportCandidate_duplicateSubclassId_fkey" FOREIGN KEY ("duplicateSubclassId") REFERENCES "Subclass"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassImportCandidate" ADD CONSTRAINT "ClassImportCandidate_matchedParentClassId_fkey" FOREIGN KEY ("matchedParentClassId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassImportCandidate" ADD CONSTRAINT "ClassImportCandidate_importedClassId_fkey" FOREIGN KEY ("importedClassId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassImportCandidate" ADD CONSTRAINT "ClassImportCandidate_importedSubclassId_fkey" FOREIGN KEY ("importedSubclassId") REFERENCES "Subclass"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FeatImportCandidate" ADD CONSTRAINT "FeatImportCandidate_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeatImportCandidate" ADD CONSTRAINT "FeatImportCandidate_duplicateFeatId_fkey" FOREIGN KEY ("duplicateFeatId") REFERENCES "Feat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FeatImportCandidate" ADD CONSTRAINT "FeatImportCandidate_importedFeatId_fkey" FOREIGN KEY ("importedFeatId") REFERENCES "Feat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassSource" ADD CONSTRAINT "ClassSource_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClassSource" ADD CONSTRAINT "ClassSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClassSource" ADD CONSTRAINT "ClassSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SubclassSource" ADD CONSTRAINT "SubclassSource_subclassId_fkey" FOREIGN KEY ("subclassId") REFERENCES "Subclass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SubclassSource" ADD CONSTRAINT "SubclassSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubclassSource" ADD CONSTRAINT "SubclassSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FeatSource" ADD CONSTRAINT "FeatSource_featId_fkey" FOREIGN KEY ("featId") REFERENCES "Feat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeatSource" ADD CONSTRAINT "FeatSource_sourceBookId_fkey" FOREIGN KEY ("sourceBookId") REFERENCES "SourceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeatSource" ADD CONSTRAINT "FeatSource_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
