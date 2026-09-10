import { prisma } from "../../lib/prisma";
import { ACTIVE_IMPORT_STATUSES, pdfImportStaleMinutes } from "./job-policy";
import { isReusableDocumentMarkdown } from "./markdown-metadata";
import { removeJobArtifacts, removePrivateFile } from "./storage";

export async function reconcileStalePdfImportJobs(now = new Date()): Promise<number> {
  const staleBefore = new Date(now.getTime() - pdfImportStaleMinutes() * 60_000);
  const stale = await prisma.importJob.findMany({
    where: {
      status: { in: ACTIVE_IMPORT_STATUSES },
      OR: [
        { lastHeartbeatAt: { lt: staleBefore } },
        { lastHeartbeatAt: null, updatedAt: { lt: staleBefore } },
      ],
    },
    select: { id: true, sourceDocumentId: true },
  });
  if (!stale.length) return 0;
  const jobIds = stale.map((job) => job.id);
  const documentIds = [...new Set(stale.map((job) => job.sourceDocumentId))];
  await prisma.$transaction([
    prisma.importJob.updateMany({
      where: { id: { in: jobIds }, status: { in: ACTIVE_IMPORT_STATUSES } },
      data: {
        status: "INTERRUPTED",
        interruptedAt: now,
        completedAt: now,
        errorMessage:
          "The local PDF worker stopped sending heartbeats. Retry this job to continue.",
      },
    }),
    prisma.sourceDocument.updateMany({
      where: { id: { in: documentIds }, processingStatus: "PROCESSING" },
      data: { processingStatus: "FAILED" },
    }),
  ]);
  return stale.length;
}

export async function createPdfImportRetryJob(previousJobId: string, reuseExtraction?: boolean) {
  const previous = await prisma.importJob.findUnique({
    where: { id: previousJobId },
    include: { sourceDocument: true },
  });
  if (!previous || previous.sourceDocument.deletedAt) {
    throw new Error("The source document is unavailable.");
  }
  if (!["INTERRUPTED", "FAILED", "CANCELLED"].includes(previous.status)) {
    throw new Error("Only interrupted, failed, or cancelled jobs can be retried.");
  }
  return prisma.importJob.create({
    data: {
      sourceDocumentId: previous.sourceDocumentId,
      ocrLanguage: previous.ocrLanguage,
      retryOfJobId: previous.id,
      reuseExtraction:
        reuseExtraction ??
        isReusableDocumentMarkdown(
          previous.sourceDocument.markdownPath,
          previous.sourceDocument.markdownMetadata,
        ),
      type: previous.type,
    },
  });
}

export async function purgePdfSourceDocument(documentId: string): Promise<{
  removed: boolean;
  activeJobId?: string;
}> {
  const document = await prisma.sourceDocument.findUnique({
    where: { id: documentId },
    include: { jobs: { select: { id: true, status: true } } },
  });
  if (!document) return { removed: false };
  const activeJob = document.jobs.find(
    (job) => job.status === "QUEUED" || ACTIVE_IMPORT_STATUSES.includes(job.status),
  );
  if (activeJob || document.processingStatus === "PROCESSING") {
    return { removed: false, activeJobId: activeJob?.id };
  }

  if (!document.deletedAt) await removePrivateFile(document.storagePath);
  await Promise.all(document.jobs.map((job) => removeJobArtifacts(job.id)));
  await prisma.$transaction(async (transaction) => {
    await transaction.sourceDocument.delete({ where: { id: document.id } });
    if (!document.sourceBookId) return;
    const sourceBook = await transaction.sourceBook.findUnique({
      where: { id: document.sourceBookId },
      select: {
        _count: {
          select: {
            documents: true,
            monsterSources: true,
            spellSources: true,
            magicItemSources: true,
            classSources: true,
            subclassSources: true,
            featSources: true,
            speciesSources: true,
            variantSources: true,
            backgroundSources: true,
          },
        },
      },
    });
    if (sourceBook && Object.values(sourceBook._count).every((count) => count === 0)) {
      await transaction.sourceBook.delete({ where: { id: document.sourceBookId } });
    }
  });
  return { removed: true };
}
