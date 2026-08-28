CREATE INDEX "ClassProgressionLevel_sourceDocumentId_idx" ON "ClassProgressionLevel"("sourceDocumentId");

ALTER TABLE "ClassProgressionLevel"
  ADD CONSTRAINT "ClassProgressionLevel_sourceDocumentId_fkey"
  FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
