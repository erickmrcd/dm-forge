"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { ACTIVE_IMPORT_STATUSES } from "@/features/pdf-import/job-policy";
import { isReusableDocumentMarkdown } from "@/features/pdf-import/markdown-metadata";
import {
  importHighConfidenceCandidates,
  importMonsterCandidate,
  type DuplicateResolution,
} from "@/features/pdf-import/candidate-importer";
import { candidateFromFormData } from "@/features/pdf-import/monster-data";
import { candidateMonsterSchema } from "@/features/pdf-import/schemas";
import { candidateMagicItemSchema, candidateSpellSchema } from "@/features/pdf-import/schemas";
import { candidateSpellFromFormData } from "@/features/pdf-import/spell-data";
import { candidateMagicItemFromFormData } from "@/features/pdf-import/magic-item-data";
import {
  candidateClassFromFormData,
  candidateFeatFromFormData,
} from "@/features/pdf-import/character-option-data";
import {
  importClassCandidate,
  importFeatCandidate,
  importHighConfidenceFeats,
} from "@/features/pdf-import/character-option-importer";
import { candidateClassSchema, candidateFeatSchema } from "@/features/pdf-import/schemas";
import { candidateBackgroundSchema, candidateSpeciesSchema } from "@/features/pdf-import/schemas";
import {
  candidateBackgroundFromFormData,
  candidateSpeciesFromFormData,
} from "@/features/pdf-import/species-background-data";
import {
  importBackgroundCandidate,
  importHighConfidenceBackgrounds,
  importHighConfidenceSpecies,
  importSpeciesCandidate,
} from "@/features/pdf-import/species-background-importer";
import {
  importHighConfidenceContentCandidates,
  importMagicItemCandidate,
  importSpellCandidate,
} from "@/features/pdf-import/content-candidate-importer";
import { createPdfImportRetryJob, purgePdfSourceDocument } from "@/features/pdf-import/job-control";
import { queuePdfImportJob } from "@/features/pdf-import/runner";
import { removeJobArtifacts, removePrivateFile } from "@/features/pdf-import/storage";
import {
  pdfContentTypeForJob,
  pdfImportJobPlan,
  uniquePdfContentTypes,
} from "@/features/pdf-import/content-types";
import { saveCandidateReview } from "@/features/pdf-import/review-state";
import type { CandidateContentType } from "@/features/pdf-import/validation";

function reviewErrorHref(jobId: string, candidateId: string, error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "The candidate could not be imported.";
  return `/compendium/import/jobs/${jobId}/review?candidate=${encodeURIComponent(candidateId)}&error=${encodeURIComponent(message)}`;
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
  const activeJob = await prisma.importJob.findFirst({
    where: {
      sourceDocumentId: document.id,
      status: { in: ["QUEUED", ...ACTIVE_IMPORT_STATUSES] },
    },
    select: { id: true },
  });
  if (activeJob) redirect(`/compendium/import/jobs/${activeJob.id}`);
  const previousJob = document.jobs[0];
  const mode = formData?.get("mode");
  const reusableMarkdown = isReusableDocumentMarkdown(
    document.markdownPath,
    document.markdownMetadata,
  );
  const reuseExtraction =
    mode !== "FULL" &&
    (reusableMarkdown || (mode === "REUSE_EXTRACTION" && !document.markdownPath));
  const requestedTypes = uniquePdfContentTypes(formData?.getAll("contentTypes") ?? []);
  const contentTypes = requestedTypes.length
    ? requestedTypes
    : [pdfContentTypeForJob(previousJob?.type ?? "MONSTER_PDF")];
  const plans = pdfImportJobPlan(contentTypes, reuseExtraction);
  const jobs = await prisma.$transaction(async (transaction) => {
    const created: { id: string }[] = [];
    for (const plan of plans) {
      created.push(
        await transaction.importJob.create({
          data: {
            sourceDocumentId: document.id,
            ocrLanguage: previousJob?.ocrLanguage ?? document.sourceBook?.language ?? "AUTO",
            retryOfJobId: created[0]?.id ?? previousJob?.id,
            reuseExtraction: plan.reuseExtraction,
            type: plan.type,
          },
        }),
      );
    }
    return created;
  });
  const firstJob = jobs[0];
  if (!firstJob) redirect("/compendium/import?error=Select+at+least+one+content+type.");
  queuePdfImportJob(firstJob.id);
  revalidatePath("/compendium/import");
  redirect(`/compendium/import/jobs/${firstJob.id}`);
}

export async function approveContentCandidateAction(
  candidateId: string,
  formData: FormData,
): Promise<void> {
  const contentType = formData.get("contentType");
  const rawResolution = formData.get("duplicateResolution");
  const resolution =
    typeof rawResolution === "string" &&
    ["ADD_SOURCE", "KEEP_SEPARATE", "REPLACE", "SKIP"].includes(rawResolution)
      ? (rawResolution as DuplicateResolution)
      : undefined;
  try {
    if (contentType === "SPELLS") {
      const candidate = await prisma.spellImportCandidate.findUnique({
        where: { id: candidateId },
      });
      if (!candidate) throw new Error("Spell candidate not found.");
      if (candidate.duplicateSpellId && !resolution)
        throw new Error("Choose a duplicate resolution.");
      const data = candidateSpellFromFormData(
        formData,
        candidateSpellSchema.parse(candidate.reviewedData ?? candidate.parsedData),
      );
      await importSpellCandidate(prisma, candidate.id, data, resolution);
      revalidatePath("/compendium/spells");
      redirect(
        `/compendium/import/jobs/${candidate.importJobId}/review?notice=Candidate+imported.`,
      );
    }
    if (contentType === "MAGIC_ITEMS") {
      const candidate = await prisma.magicItemImportCandidate.findUnique({
        where: { id: candidateId },
      });
      if (!candidate) throw new Error("Magic item candidate not found.");
      if (candidate.duplicateMagicItemId && !resolution)
        throw new Error("Choose a duplicate resolution.");
      const data = candidateMagicItemFromFormData(
        formData,
        candidateMagicItemSchema.parse(candidate.reviewedData ?? candidate.parsedData),
      );
      await importMagicItemCandidate(prisma, candidate.id, data, resolution);
      revalidatePath("/compendium/magic-items");
      redirect(
        `/compendium/import/jobs/${candidate.importJobId}/review?notice=Candidate+imported.`,
      );
    }
    if (contentType === "CHARACTER_CLASSES") {
      const candidate = await prisma.classImportCandidate.findUnique({
        where: { id: candidateId },
      });
      if (!candidate) throw new Error("Class candidate not found.");
      if ((candidate.duplicateClassId || candidate.duplicateSubclassId) && !resolution)
        throw new Error("Choose a duplicate resolution.");
      const data = candidateClassFromFormData(
        formData,
        candidateClassSchema.parse(candidate.reviewedData ?? candidate.parsedData),
      );
      const selectedParent = formData.get("parentClassId");
      await importClassCandidate(
        prisma,
        candidate.id,
        data,
        resolution,
        typeof selectedParent === "string" && selectedParent ? selectedParent : undefined,
      );
      revalidatePath("/compendium/classes");
      revalidatePath("/compendium/subclasses");
      redirect(
        `/compendium/import/jobs/${candidate.importJobId}/review?notice=Class+candidate+imported.`,
      );
    }
    if (contentType === "FEATS") {
      const candidate = await prisma.featImportCandidate.findUnique({ where: { id: candidateId } });
      if (!candidate) throw new Error("Feat candidate not found.");
      if (candidate.duplicateFeatId && !resolution)
        throw new Error("Choose a duplicate resolution.");
      const data = candidateFeatFromFormData(
        formData,
        candidateFeatSchema.parse(candidate.reviewedData ?? candidate.parsedData),
      );
      await importFeatCandidate(prisma, candidate.id, data, resolution);
      revalidatePath("/compendium/feats");
      redirect(
        `/compendium/import/jobs/${candidate.importJobId}/review?notice=Feat+candidate+imported.`,
      );
    }
    if (contentType === "SPECIES") {
      const candidate = await prisma.speciesImportCandidate.findUnique({
        where: { id: candidateId },
      });
      if (!candidate) throw new Error("Species candidate not found.");
      if ((candidate.duplicateSpeciesId || candidate.duplicateVariantId) && !resolution)
        throw new Error("Choose a duplicate resolution.");
      const data = candidateSpeciesFromFormData(
        formData,
        candidateSpeciesSchema.parse(candidate.reviewedData ?? candidate.parsedData),
      );
      const selectedParent = formData.get("parentSpeciesId");
      await importSpeciesCandidate(
        prisma,
        candidate.id,
        data,
        resolution,
        typeof selectedParent === "string" && selectedParent ? selectedParent : undefined,
      );
      revalidatePath("/compendium/species");
      redirect(
        `/compendium/import/jobs/${candidate.importJobId}/review?notice=Species+candidate+imported.`,
      );
    }
    if (contentType === "BACKGROUNDS") {
      const candidate = await prisma.backgroundImportCandidate.findUnique({
        where: { id: candidateId },
      });
      if (!candidate) throw new Error("Background candidate not found.");
      if (candidate.duplicateBackgroundId && !resolution)
        throw new Error("Choose a duplicate resolution.");
      const data = candidateBackgroundFromFormData(
        formData,
        candidateBackgroundSchema.parse(candidate.reviewedData ?? candidate.parsedData),
      );
      await importBackgroundCandidate(prisma, candidate.id, data, resolution);
      revalidatePath("/compendium/backgrounds");
      redirect(
        `/compendium/import/jobs/${candidate.importJobId}/review?notice=Background+candidate+imported.`,
      );
    }
    throw new Error("Unsupported candidate content type.");
  } catch (error) {
    if (typeof error === "object" && error !== null && "digest" in error) throw error;
    const jobId = String(formData.get("jobId") ?? "");
    redirect(reviewErrorHref(jobId, candidateId, error));
  }
}

export async function rejectContentCandidateAction(candidateId: string, formData: FormData) {
  const contentType = formData.get("contentType");
  const jobId = String(formData.get("jobId") ?? "");
  try {
    if (contentType === "SPELLS")
      await importSpellCandidate(prisma, candidateId, undefined, "SKIP");
    else if (contentType === "MAGIC_ITEMS")
      await importMagicItemCandidate(prisma, candidateId, undefined, "SKIP");
    else if (contentType === "CHARACTER_CLASSES")
      await importClassCandidate(prisma, candidateId, undefined, "SKIP");
    else if (contentType === "FEATS")
      await importFeatCandidate(prisma, candidateId, undefined, "SKIP");
    else if (contentType === "SPECIES")
      await importSpeciesCandidate(prisma, candidateId, undefined, "SKIP");
    else if (contentType === "BACKGROUNDS")
      await importBackgroundCandidate(prisma, candidateId, undefined, "SKIP");
    else throw new Error("Unsupported candidate content type.");
  } catch (error) {
    redirect(reviewErrorHref(jobId, candidateId, error));
  }
  revalidatePath(`/compendium/import/jobs/${jobId}`);
  redirect(`/compendium/import/jobs/${jobId}/review?notice=Candidate+rejected.`);
}

export async function saveCandidateReviewAction(candidateId: string, formData: FormData) {
  const rawContentType = formData.get("contentType");
  const contentTypes = new Set<CandidateContentType>([
    "MONSTERS",
    "SPELLS",
    "MAGIC_ITEMS",
    "CHARACTER_CLASSES",
    "FEATS",
    "SPECIES",
    "BACKGROUNDS",
  ]);
  const contentType =
    typeof rawContentType === "string" && contentTypes.has(rawContentType as CandidateContentType)
      ? (rawContentType as CandidateContentType)
      : null;
  const fallbackJobId = String(formData.get("jobId") ?? "");
  if (!contentType)
    redirect(reviewErrorHref(fallbackJobId, candidateId, "Unsupported candidate content type."));
  try {
    const saved = await saveCandidateReview(prisma, candidateId, contentType, formData);
    revalidatePath(`/compendium/import/jobs/${saved.jobId}`);
    redirect(
      `/compendium/import/jobs/${saved.jobId}/review?candidate=${encodeURIComponent(candidateId)}&notice=Review+changes+saved+and+revalidated.`,
    );
  } catch (error) {
    if (typeof error === "object" && error !== null && "digest" in error) throw error;
    redirect(reviewErrorHref(fallbackJobId, candidateId, error));
  }
}

export async function importHighConfidenceFeatAction(jobId: string) {
  try {
    const count = await importHighConfidenceFeats(prisma, jobId);
    revalidatePath("/compendium/feats");
    redirect(
      `/compendium/import/jobs/${jobId}/review?notice=${count}+high-confidence+feat(s)+imported.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bulk feat import failed.";
    redirect(`/compendium/import/jobs/${jobId}/review?error=${encodeURIComponent(message)}`);
  }
}

export async function importHighConfidenceSpeciesAction(jobId: string) {
  try {
    const count = await importHighConfidenceSpecies(prisma, jobId);
    revalidatePath("/compendium/species");
    redirect(
      `/compendium/import/jobs/${jobId}/review?notice=${count}+high-confidence+Species+candidate(s)+imported.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bulk Species import failed.";
    redirect(`/compendium/import/jobs/${jobId}/review?error=${encodeURIComponent(message)}`);
  }
}

export async function importHighConfidenceBackgroundAction(jobId: string) {
  try {
    const count = await importHighConfidenceBackgrounds(prisma, jobId);
    revalidatePath("/compendium/backgrounds");
    redirect(
      `/compendium/import/jobs/${jobId}/review?notice=${count}+high-confidence+Background(s)+imported.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bulk Background import failed.";
    redirect(`/compendium/import/jobs/${jobId}/review?error=${encodeURIComponent(message)}`);
  }
}

export async function importHighConfidenceContentAction(
  jobId: string,
  type: "SPELL_PDF" | "MAGIC_ITEM_PDF",
) {
  try {
    const count = await importHighConfidenceContentCandidates(prisma, jobId, type);
    revalidatePath(type === "SPELL_PDF" ? "/compendium/spells" : "/compendium/magic-items");
    redirect(
      `/compendium/import/jobs/${jobId}/review?notice=${count}+high-confidence+candidate(s)+imported.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bulk import failed.";
    redirect(`/compendium/import/jobs/${jobId}/review?error=${encodeURIComponent(message)}`);
  }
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
  if (document.processingStatus === "PROCESSING") {
    redirect(
      "/compendium/import?error=The+document+worker+is+still+finishing.+Wait+before+deleting+it.",
    );
  }
  await removePrivateFile(document.storagePath);
  await Promise.all(document.jobs.map((job) => removeJobArtifacts(job.id)));
  await prisma.sourceDocument.update({
    where: { id: document.id },
    data: {
      processingStatus: "DELETED",
      deletedAt: new Date(),
      markdownPath: null,
      markdownMetadata: Prisma.DbNull,
    },
  });
  revalidatePath("/compendium/import");
  redirect(
    "/compendium/import?notice=The+private+PDF+and+generated+Markdown+were+deleted.+Imported+Compendium+entries+were+preserved.",
  );
}

export async function purgeSourceDocumentAction(documentId: string): Promise<void> {
  const result = await purgePdfSourceDocument(documentId);
  if (result.activeJobId) {
    redirect(
      `/compendium/import/jobs/${result.activeJobId}?error=Wait+for+processing+to+finish+before+removing+the+import+history.`,
    );
  }
  if (!result.removed)
    redirect(
      "/compendium/import?error=The+document+is+still+being+processed+and+could+not+be+removed.",
    );
  revalidatePath("/compendium/import");
  redirect(
    "/compendium/import?notice=The+document+and+its+import+history+were+removed.+You+can+upload+the+same+PDF+again.",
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
    const fallback = candidateMonsterSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = candidateFromFormData(formData, fallback);
    await importMonsterCandidate(prisma, candidate.id, data, resolution);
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
