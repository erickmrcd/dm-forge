"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { slugify } from "@/domain/monster";
import { prisma } from "@/lib/prisma";
import {
  importHighConfidenceCandidates,
  importMonsterCandidate,
  type DuplicateResolution,
} from "@/features/pdf-import/candidate-importer";
import { candidateFromFormData } from "@/features/pdf-import/monster-data";
import { candidateMonsterSchema } from "@/features/pdf-import/schemas";
import { createPdfImportRetryJob } from "@/features/pdf-import/job-control";
import { queuePdfImportJob } from "@/features/pdf-import/runner";
import {
  pdfSha256,
  removeJobArtifacts,
  removePrivateFile,
  sanitizeOriginalFilename,
  storePdf,
  validatePdfBytes,
} from "@/features/pdf-import/storage";

export type ImportActionState = { error?: string; existingJobId?: string };

const uploadSchema = z.object({
  title: z.string().trim().min(1, "Book title is required.").max(200),
  shortName: z.string().trim().max(80).optional(),
  publisher: z.string().trim().max(160).optional(),
  ruleset: z.enum(["DND_5E_2014", "DND_5E_2024", "OTHER"]),
  language: z.enum(["AUTO", "ENGLISH", "SPANISH", "ENGLISH_SPANISH"]),
});

function actionError(error: unknown): string {
  console.error(error);
  return error instanceof Error ? error.message : "The PDF import could not be started.";
}

function reviewErrorHref(jobId: string, candidateId: string, error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "The candidate could not be imported.";
  return `/compendium/import/jobs/${jobId}/review?candidate=${encodeURIComponent(candidateId)}&error=${encodeURIComponent(message)}`;
}

export async function createPdfImportAction(
  _state: ImportActionState,
  formData: FormData,
): Promise<ImportActionState> {
  const parsed = uploadSchema.safeParse({
    title: formData.get("title"),
    shortName: formData.get("shortName"),
    publisher: formData.get("publisher"),
    ruleset: formData.get("ruleset"),
    language: formData.get("language"),
  });
  if (!parsed.success)
    return { error: parsed.error.issues.map((issue) => issue.message).join(" ") };
  const upload = formData.get("document");
  if (!(upload instanceof File)) return { error: "Select a PDF to import." };

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await upload.arrayBuffer());
    validatePdfBytes(bytes, upload.name, upload.type);
  } catch (error) {
    return { error: actionError(error) };
  }

  const sha256 = pdfSha256(bytes);
  const existing = await prisma.sourceDocument.findUnique({
    where: { sha256 },
    include: { jobs: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (existing) {
    return {
      error: "This document has already been imported.",
      existingJobId: existing.jobs[0]?.id,
    };
  }

  let stored: Awaited<ReturnType<typeof storePdf>> | undefined;
  let jobId: string;
  try {
    stored = await storePdf(bytes);
    const suffix = crypto.randomUUID().slice(0, 8);
    const result = await prisma.$transaction(async (transaction) => {
      const book = await transaction.sourceBook.create({
        data: {
          slug: `${slugify(parsed.data.title) || "private-book"}-${suffix}`,
          title: parsed.data.title,
          shortName: parsed.data.shortName || null,
          publisher: parsed.data.publisher || null,
          ruleset: parsed.data.ruleset,
          language: parsed.data.language,
          sourceType: "PRIVATE",
        },
      });
      const document = await transaction.sourceDocument.create({
        data: {
          sourceBookId: book.id,
          title: parsed.data.title,
          originalFilename: sanitizeOriginalFilename(upload.name),
          storedFilename: stored!.storedFilename,
          storagePath: stored!.storagePath,
          sha256,
          mimeType: "application/pdf",
          fileSize: BigInt(bytes.byteLength),
        },
      });
      return transaction.importJob.create({
        data: { sourceDocumentId: document.id, ocrLanguage: parsed.data.language },
      });
    });
    jobId = result.id;
    queuePdfImportJob(jobId);
  } catch (error) {
    if (stored) await removePrivateFile(stored.storagePath).catch(() => undefined);
    return { error: actionError(error) };
  }
  revalidatePath("/compendium/import");
  redirect(`/compendium/import/jobs/${jobId}`);
}

export async function reprocessDocumentAction(
  documentId: string,
  formData?: FormData,
): Promise<void> {
  const document = await prisma.sourceDocument.findUnique({
    where: { id: documentId },
    include: { sourceBook: true, jobs: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!document || document.deletedAt)
    redirect("/compendium/import?error=The+source+document+is+unavailable.");
  const previousJob = document.jobs[0];
  const reuseExtraction = formData?.get("mode") === "REUSE_EXTRACTION";
  const job = await prisma.importJob.create({
    data: {
      sourceDocumentId: document.id,
      ocrLanguage: previousJob?.ocrLanguage ?? document.sourceBook?.language ?? "AUTO",
      retryOfJobId: previousJob?.id,
      reuseExtraction,
    },
  });
  queuePdfImportJob(job.id);
  revalidatePath("/compendium/import");
  redirect(`/compendium/import/jobs/${job.id}`);
}

export async function retryImportJobAction(jobId: string): Promise<void> {
  let retry;
  try {
    retry = await createPdfImportRetryJob(jobId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The job cannot be retried.";
    redirect(`/compendium/import/jobs/${jobId}?error=${encodeURIComponent(message)}`);
  }
  queuePdfImportJob(retry.id);
  revalidatePath("/compendium/import");
  redirect(`/compendium/import/jobs/${retry.id}`);
}

export async function cancelImportJobAction(jobId: string): Promise<void> {
  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    select: { status: true, sourceDocumentId: true },
  });
  if (!job) redirect("/compendium/import");
  const cancellable = [
    "QUEUED",
    "ANALYZING",
    "EXTRACTING",
    "OCR",
    "DETECTING",
    "PARSING",
    "VALIDATING",
  ] as const;
  if (!cancellable.includes(job.status as (typeof cancellable)[number])) {
    redirect(`/compendium/import/jobs/${jobId}?error=This+job+can+no+longer+be+cancelled.`);
  }
  const now = new Date();
  await prisma.$transaction([
    prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        completedAt: now,
        errorMessage: null,
      },
    }),
    ...(job.status === "QUEUED"
      ? [
          prisma.sourceDocument.update({
            where: { id: job.sourceDocumentId },
            data: { processingStatus: "STORED" },
          }),
        ]
      : []),
  ]);
  revalidatePath(`/compendium/import/jobs/${jobId}`);
  revalidatePath("/compendium/import");
  redirect(`/compendium/import/jobs/${jobId}`);
}

export async function deleteSourceDocumentAction(documentId: string): Promise<void> {
  const document = await prisma.sourceDocument.findUnique({
    where: { id: documentId },
    include: {
      jobs: {
        select: { id: true, status: true },
      },
    },
  });
  if (!document) redirect("/compendium/import");
  const activeJob = document.jobs.find((job) =>
    ["QUEUED", "ANALYZING", "EXTRACTING", "OCR", "DETECTING", "PARSING", "VALIDATING"].includes(
      job.status,
    ),
  );
  if (activeJob) {
    redirect(
      `/compendium/import/jobs/${activeJob.id}?error=Wait+for+processing+to+finish+before+deleting+the+document.`,
    );
  }
  await removePrivateFile(document.storagePath);
  await Promise.all(document.jobs.map((job) => removeJobArtifacts(job.id)));
  await prisma.sourceDocument.update({
    where: { id: document.id },
    data: { processingStatus: "DELETED", deletedAt: new Date() },
  });
  revalidatePath("/compendium/import");
  redirect(
    "/compendium/import?notice=The+private+PDF+was+deleted.+Imported+monsters+were+preserved.",
  );
}

export async function approveCandidateAction(
  candidateId: string,
  formData: FormData,
): Promise<void> {
  const candidate = await prisma.monsterImportCandidate.findUnique({ where: { id: candidateId } });
  if (!candidate) redirect("/compendium/import?error=Import+candidate+not+found.");
  const rawResolution = formData.get("duplicateResolution");
  const resolution =
    typeof rawResolution === "string" &&
    ["ADD_SOURCE", "KEEP_SEPARATE", "REPLACE", "SKIP"].includes(rawResolution)
      ? (rawResolution as DuplicateResolution)
      : undefined;
  if (candidate.duplicateMonsterId && !resolution) {
    redirect(
      reviewErrorHref(candidate.importJobId, candidate.id, "Choose a duplicate resolution."),
    );
  }
  try {
    const fallback = candidateMonsterSchema.parse(candidate.parsedData);
    const data = candidateFromFormData(formData, fallback);
    await importMonsterCandidate(prisma, candidate.id, data, resolution ?? "KEEP_SEPARATE");
  } catch (error) {
    redirect(reviewErrorHref(candidate.importJobId, candidate.id, error));
  }
  revalidatePath(`/compendium/import/jobs/${candidate.importJobId}`);
  revalidatePath("/compendium/monsters");
  redirect(`/compendium/import/jobs/${candidate.importJobId}/review?notice=Candidate+imported.`);
}

export async function rejectCandidateAction(candidateId: string): Promise<void> {
  const candidate = await prisma.monsterImportCandidate.findUnique({ where: { id: candidateId } });
  if (!candidate) redirect("/compendium/import");
  try {
    await importMonsterCandidate(prisma, candidate.id, undefined, "SKIP");
  } catch (error) {
    redirect(reviewErrorHref(candidate.importJobId, candidate.id, error));
  }
  revalidatePath(`/compendium/import/jobs/${candidate.importJobId}`);
  redirect(`/compendium/import/jobs/${candidate.importJobId}/review?notice=Candidate+rejected.`);
}

export async function importHighConfidenceAction(jobId: string): Promise<void> {
  try {
    const count = await importHighConfidenceCandidates(prisma, jobId);
    revalidatePath(`/compendium/import/jobs/${jobId}`);
    revalidatePath("/compendium/monsters");
    redirect(
      `/compendium/import/jobs/${jobId}/review?notice=${count}+high-confidence+candidate(s)+imported.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bulk import failed.";
    redirect(`/compendium/import/jobs/${jobId}/review?error=${encodeURIComponent(message)}`);
  }
}
