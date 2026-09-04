import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { candidateClassFromFormData, candidateFeatFromFormData } from "./character-option-data";
import { candidateMagicItemFromFormData } from "./magic-item-data";
import { candidateFromFormData } from "./monster-data";
import {
  candidateBackgroundSchema,
  candidateClassSchema,
  candidateFeatSchema,
  candidateMagicItemSchema,
  candidateMonsterSchema,
  candidateSpeciesSchema,
  candidateSpellSchema,
} from "./schemas";
import {
  candidateBackgroundFromFormData,
  candidateSpeciesFromFormData,
} from "./species-background-data";
import { candidateSpellFromFormData } from "./spell-data";
import {
  candidateStatusForValidation,
  legacyIssueBuckets,
  resolveClassFeatureLevels,
  validateBackgroundCandidateData,
  validateClassCandidate,
  validateFeatCandidateData,
  validateMagicItemCandidateData,
  validateMonsterCandidate,
  validateSpeciesCandidateData,
  validateSpellCandidateData,
  type CandidateContentType,
  type ValidationContext,
  type ValidationResult,
} from "./validation";

const pendingStatuses = new Set(["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"]);

type CandidateSource = {
  importJobId: string;
  sourcePageStart: number;
  sourcePageEnd: number;
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW";
  status: string;
  importJob: {
    sourceDocument: {
      id: string;
      pageCount: number | null;
      sourceBook: {
        id: string;
        ruleset: "DND_5E_2014" | "DND_5E_2024" | "OTHER";
      } | null;
    };
  };
};

function validationContext(candidate: CandidateSource, duplicate: boolean): ValidationContext {
  const document = candidate.importJob.sourceDocument;
  return {
    ruleset: document.sourceBook?.ruleset,
    privateImport: true,
    sourceBookId: document.sourceBook?.id,
    sourceDocumentId: document.id,
    sourcePageStart: candidate.sourcePageStart,
    sourcePageEnd: candidate.sourcePageEnd,
    sourcePageCount: document.pageCount,
    duplicate,
  };
}

function assertReviewable(candidate: CandidateSource) {
  if (!pendingStatuses.has(candidate.status))
    throw new Error("This candidate has already been resolved and cannot be edited.");
}

function persistenceData(
  data: Prisma.InputJsonValue,
  validation: ValidationResult,
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW",
) {
  const legacy = legacyIssueBuckets(validation);
  return {
    reviewedData: data,
    validationIssues: validation.issues as Prisma.InputJsonValue,
    validatedAt: new Date(),
    validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
    warnings: legacy.warnings as Prisma.InputJsonValue,
    status: candidateStatusForValidation(validation, confidenceLevel),
  };
}

function logValidation(
  jobId: string,
  candidateId: string,
  contentType: CandidateContentType,
  validation: ValidationResult,
) {
  for (const issue of validation.issues) {
    console.info("pdf-import validation", {
      jobId,
      candidateId,
      contentType,
      validationCode: issue.code,
      severity: issue.severity,
    });
  }
}

export async function saveCandidateReview(
  client: PrismaClient,
  candidateId: string,
  contentType: CandidateContentType,
  formData: FormData,
): Promise<{ jobId: string; validation: ValidationResult }> {
  if (contentType === "MONSTERS") {
    const candidate = await client.monsterImportCandidate.findUnique({
      where: { id: candidateId },
      include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    });
    if (!candidate) throw new Error("Monster candidate not found.");
    assertReviewable(candidate);
    const fallback = candidateMonsterSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = candidateFromFormData(formData, fallback);
    const validation = validateMonsterCandidate(
      data,
      validationContext(candidate, Boolean(candidate.duplicateMonsterId)),
    );
    await client.monsterImportCandidate.update({
      where: { id: candidate.id },
      data: persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
    });
    logValidation(candidate.importJobId, candidate.id, contentType, validation);
    return { jobId: candidate.importJobId, validation };
  }

  if (contentType === "SPELLS") {
    const candidate = await client.spellImportCandidate.findUnique({
      where: { id: candidateId },
      include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    });
    if (!candidate) throw new Error("Spell candidate not found.");
    assertReviewable(candidate);
    const fallback = candidateSpellSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = candidateSpellFromFormData(formData, fallback);
    const validation = validateSpellCandidateData(
      data,
      validationContext(candidate, Boolean(candidate.duplicateSpellId)),
    );
    await client.spellImportCandidate.update({
      where: { id: candidate.id },
      data: persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
    });
    logValidation(candidate.importJobId, candidate.id, contentType, validation);
    return { jobId: candidate.importJobId, validation };
  }

  if (contentType === "MAGIC_ITEMS") {
    const candidate = await client.magicItemImportCandidate.findUnique({
      where: { id: candidateId },
      include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    });
    if (!candidate) throw new Error("Magic item candidate not found.");
    assertReviewable(candidate);
    const fallback = candidateMagicItemSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = candidateMagicItemFromFormData(formData, fallback);
    const validation = validateMagicItemCandidateData(
      data,
      validationContext(candidate, Boolean(candidate.duplicateMagicItemId)),
    );
    await client.magicItemImportCandidate.update({
      where: { id: candidate.id },
      data: persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
    });
    logValidation(candidate.importJobId, candidate.id, contentType, validation);
    return { jobId: candidate.importJobId, validation };
  }

  if (contentType === "CHARACTER_CLASSES") {
    const candidate = await client.classImportCandidate.findUnique({
      where: { id: candidateId },
      include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    });
    if (!candidate) throw new Error("Class candidate not found.");
    assertReviewable(candidate);
    const fallback = candidateClassSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = resolveClassFeatureLevels(candidateClassFromFormData(formData, fallback));
    const selectedParent = formData.get("parentClassId");
    let parentClassId = candidate.matchedParentClassId;
    if (data.candidateKind === "SUBCLASS" && typeof selectedParent === "string" && selectedParent) {
      const book = candidate.importJob.sourceDocument.sourceBook;
      const parent = await client.characterClass.findFirst({
        where: { id: selectedParent, ...(book ? { ruleset: book.ruleset } : {}) },
        select: { id: true },
      });
      if (!parent) throw new Error("The selected parent class is not available in this ruleset.");
      parentClassId = parent.id;
    }
    const validation = validateClassCandidate(data, {
      ...validationContext(
        candidate,
        Boolean(candidate.duplicateClassId || candidate.duplicateSubclassId),
      ),
      parentEntityResolved: data.candidateKind === "CLASS" || Boolean(parentClassId),
    });
    await client.classImportCandidate.update({
      where: { id: candidate.id },
      data: {
        ...persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
        matchedParentClassId: data.candidateKind === "SUBCLASS" ? parentClassId : undefined,
      },
    });
    logValidation(candidate.importJobId, candidate.id, contentType, validation);
    return { jobId: candidate.importJobId, validation };
  }

  if (contentType === "FEATS") {
    const candidate = await client.featImportCandidate.findUnique({
      where: { id: candidateId },
      include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    });
    if (!candidate) throw new Error("Feat candidate not found.");
    assertReviewable(candidate);
    const fallback = candidateFeatSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = candidateFeatFromFormData(formData, fallback);
    const validation = validateFeatCandidateData(
      data,
      validationContext(candidate, Boolean(candidate.duplicateFeatId)),
    );
    await client.featImportCandidate.update({
      where: { id: candidate.id },
      data: persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
    });
    logValidation(candidate.importJobId, candidate.id, contentType, validation);
    return { jobId: candidate.importJobId, validation };
  }

  if (contentType === "SPECIES") {
    const candidate = await client.speciesImportCandidate.findUnique({
      where: { id: candidateId },
      include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    });
    if (!candidate) throw new Error("Species candidate not found.");
    assertReviewable(candidate);
    const fallback = candidateSpeciesSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const data = candidateSpeciesFromFormData(formData, fallback);
    const selectedParent = formData.get("parentSpeciesId");
    let parentSpeciesId = candidate.matchedParentSpeciesId;
    if (data.candidateKind === "VARIANT" && typeof selectedParent === "string" && selectedParent) {
      const book = candidate.importJob.sourceDocument.sourceBook;
      const parent = await client.species.findFirst({
        where: { id: selectedParent, ...(book ? { ruleset: book.ruleset } : {}) },
        select: { id: true },
      });
      if (!parent) throw new Error("The selected parent Species is not available in this ruleset.");
      parentSpeciesId = parent.id;
    }
    const validation = validateSpeciesCandidateData(data, {
      ...validationContext(
        candidate,
        Boolean(candidate.duplicateSpeciesId || candidate.duplicateVariantId),
      ),
      parentEntityResolved: data.candidateKind === "SPECIES" || Boolean(parentSpeciesId),
    });
    await client.speciesImportCandidate.update({
      where: { id: candidate.id },
      data: {
        ...persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
        matchedParentSpeciesId: data.candidateKind === "VARIANT" ? parentSpeciesId : undefined,
      },
    });
    logValidation(candidate.importJobId, candidate.id, contentType, validation);
    return { jobId: candidate.importJobId, validation };
  }

  const candidate = await client.backgroundImportCandidate.findUnique({
    where: { id: candidateId },
    include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
  });
  if (!candidate) throw new Error("Background candidate not found.");
  assertReviewable(candidate);
  const fallback = candidateBackgroundSchema.parse(candidate.reviewedData ?? candidate.parsedData);
  const data = candidateBackgroundFromFormData(formData, fallback);
  const validation = validateBackgroundCandidateData(
    data,
    validationContext(candidate, Boolean(candidate.duplicateBackgroundId)),
  );
  await client.backgroundImportCandidate.update({
    where: { id: candidate.id },
    data: persistenceData(data as Prisma.InputJsonValue, validation, candidate.confidenceLevel),
  });
  logValidation(candidate.importJobId, candidate.id, contentType, validation);
  return { jobId: candidate.importJobId, validation };
}
