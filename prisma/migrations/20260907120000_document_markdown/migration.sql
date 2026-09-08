-- Optional document artifacts preserve compatibility with existing private PDFs.
ALTER TABLE "SourceDocument"
ADD COLUMN "markdownPath" TEXT,
ADD COLUMN "markdownMetadata" JSONB;
