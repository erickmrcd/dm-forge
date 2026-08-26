-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('SRD_5_1', 'HOMEBREW');

-- Preserve v0.1 provenance while adopting the shared source metadata name.
ALTER TABLE "Monster" RENAME COLUMN "source" TO "sourceReference";

-- Add new columns as nullable first so existing homebrew rows can be backfilled.
ALTER TABLE "Monster"
ADD COLUMN     "armorClassDescription" TEXT,
ADD COLUMN     "burrowSpeed" INTEGER,
ADD COLUMN     "challengeRatingValue" DECIMAL(6,3),
ADD COLUMN     "climbSpeed" INTEGER,
ADD COLUMN     "flySpeed" INTEGER,
ADD COLUMN     "hover" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passivePerception" INTEGER,
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "sourceType" "SourceType" NOT NULL DEFAULT 'HOMEBREW',
ADD COLUMN     "subtype" TEXT,
ADD COLUMN     "swimSpeed" INTEGER,
ADD COLUMN     "walkSpeed" INTEGER;

UPDATE "Monster"
SET
  "slug" = TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER("name"), '[^a-z0-9]+', '-', 'g'))
    || '-homebrew-' || LEFT("id", 8),
  "challengeRatingValue" = CASE "challengeRating"
    WHEN '0' THEN 0
    WHEN '1/8' THEN 0.125
    WHEN '1/4' THEN 0.25
    WHEN '1/2' THEN 0.5
    ELSE CASE
      WHEN "challengeRating" ~ '^[0-9]+(\.[0-9]+)?$' THEN "challengeRating"::DECIMAL
      ELSE 0
    END
  END,
  "walkSpeed" = CASE
    WHEN "speed" ~ '[0-9]+[[:space:]]*ft' THEN (SUBSTRING("speed" FROM '([0-9]+)[[:space:]]*ft'))::INTEGER
    ELSE NULL
  END,
  "passivePerception" = CASE
    WHEN "senses" ~* 'passive Perception[[:space:]]+[0-9]+' THEN
      (SUBSTRING("senses" FROM '(?i)passive Perception[[:space:]]+([0-9]+)'))::INTEGER
    ELSE NULL
  END;

ALTER TABLE "Monster"
ALTER COLUMN "slug" SET NOT NULL,
ALTER COLUMN "challengeRatingValue" SET NOT NULL;

-- AlterTable
ALTER TABLE "Npc" ADD COLUMN     "baseMonsterId" TEXT;

-- CreateTable
CREATE TABLE "Condition" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL DEFAULT 'SRD_5_1',
    "sourceReference" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Condition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipment" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "cost" TEXT,
    "weight" DECIMAL(8,2),
    "properties" JSONB NOT NULL DEFAULT '[]',
    "sourceType" "SourceType" NOT NULL DEFAULT 'SRD_5_1',
    "sourceReference" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleArticle" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL DEFAULT 'SRD_5_1',
    "sourceReference" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RuleArticle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Condition_slug_key" ON "Condition"("slug");

-- CreateIndex
CREATE INDEX "Condition_name_idx" ON "Condition"("name");

-- CreateIndex
CREATE INDEX "Condition_sourceType_idx" ON "Condition"("sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "Equipment_slug_key" ON "Equipment"("slug");

-- CreateIndex
CREATE INDEX "Equipment_name_idx" ON "Equipment"("name");

-- CreateIndex
CREATE INDEX "Equipment_category_idx" ON "Equipment"("category");

-- CreateIndex
CREATE INDEX "Equipment_sourceType_idx" ON "Equipment"("sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "RuleArticle_slug_key" ON "RuleArticle"("slug");

-- CreateIndex
CREATE INDEX "RuleArticle_title_idx" ON "RuleArticle"("title");

-- CreateIndex
CREATE INDEX "RuleArticle_category_idx" ON "RuleArticle"("category");

-- CreateIndex
CREATE INDEX "RuleArticle_sourceType_idx" ON "RuleArticle"("sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "Monster_slug_key" ON "Monster"("slug");

-- CreateIndex
CREATE INDEX "Monster_challengeRatingValue_idx" ON "Monster"("challengeRatingValue");

-- CreateIndex
CREATE INDEX "Monster_type_idx" ON "Monster"("type");

-- CreateIndex
CREATE INDEX "Monster_size_idx" ON "Monster"("size");

-- CreateIndex
CREATE INDEX "Monster_sourceType_idx" ON "Monster"("sourceType");

-- CreateIndex
CREATE INDEX "Npc_baseMonsterId_idx" ON "Npc"("baseMonsterId");

-- AddForeignKey
ALTER TABLE "Npc" ADD CONSTRAINT "Npc_baseMonsterId_fkey" FOREIGN KEY ("baseMonsterId") REFERENCES "Monster"("id") ON DELETE SET NULL ON UPDATE CASCADE;
