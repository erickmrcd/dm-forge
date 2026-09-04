-- Preserve parser output while allowing reviewed corrections and the latest
-- common validation result to survive a browser refresh or application restart.
ALTER TABLE "MonsterImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

ALTER TABLE "SpellImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

ALTER TABLE "MagicItemImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

ALTER TABLE "ClassImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

ALTER TABLE "FeatImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

ALTER TABLE "SpeciesImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

ALTER TABLE "BackgroundImportCandidate"
  ADD COLUMN "reviewedData" JSONB,
  ADD COLUMN "validationIssues" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "validatedAt" TIMESTAMP(3);

-- Carry forward existing worker validation so in-flight review jobs retain
-- their diagnostics. New validation writes use ERROR/WARNING/INFO severities.
DO $$
DECLARE
  candidate_table TEXT;
BEGIN
  FOREACH candidate_table IN ARRAY ARRAY[
    'MonsterImportCandidate',
    'SpellImportCandidate',
    'MagicItemImportCandidate',
    'ClassImportCandidate',
    'FeatImportCandidate',
    'SpeciesImportCandidate',
    'BackgroundImportCandidate'
  ]
  LOOP
    EXECUTE format(
      'UPDATE %I SET "validationIssues" =
        COALESCE((
          SELECT jsonb_agg(
            CASE WHEN issue->>''severity'' = ''INVALID''
              THEN jsonb_set(issue, ''{severity}'', ''"ERROR"''::jsonb)
              ELSE issue
            END
          )
          FROM jsonb_array_elements(COALESCE("validationErrors", ''[]''::jsonb)) issue
        ), ''[]''::jsonb) || COALESCE("warnings", ''[]''::jsonb)',
      candidate_table
    );
  END LOOP;
END $$;
