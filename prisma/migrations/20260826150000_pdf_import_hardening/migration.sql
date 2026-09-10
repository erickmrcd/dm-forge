-- Extend the durable PDF-import lifecycle without rebuilding or deleting existing data.
ALTER TYPE "ImportJobStatus" ADD VALUE 'INTERRUPTED' BEFORE 'FAILED';

ALTER TABLE "ImportJob"
ADD COLUMN "currentPage" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3),
ADD COLUMN "interruptedAt" TIMESTAMP(3),
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "pageMetadata" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "reuseExtraction" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "retryOfJobId" TEXT;

ALTER TABLE "MonsterImportCandidate"
ADD COLUMN "sourceFragments" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "continuationConfidence" DECIMAL(5,4);

CREATE INDEX "ImportJob_status_lastHeartbeatAt_idx" ON "ImportJob"("status", "lastHeartbeatAt");
CREATE INDEX "ImportJob_retryOfJobId_idx" ON "ImportJob"("retryOfJobId");

ALTER TABLE "ImportJob"
ADD CONSTRAINT "ImportJob_retryOfJobId_fkey"
FOREIGN KEY ("retryOfJobId") REFERENCES "ImportJob"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
