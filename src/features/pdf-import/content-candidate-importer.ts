import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { slugify } from "../../domain/monster";
import type { DuplicateResolution } from "./candidate-importer";
import {
  candidateMagicItemSchema,
  candidateSpellSchema,
  type CandidateMagicItemData,
  type CandidateSpellData,
} from "./schemas";
import { importableMagicItemData } from "./magic-item-data";
import { importableSpellData } from "./spell-data";
import {
  assertCanApprove,
  isBulkImportable,
  legacyIssueBuckets,
  validateMagicItemCandidateData,
  validateSpellCandidateData,
} from "./validation";

type DatabaseClient = PrismaClient;

function importMethod(method: "NATIVE" | "OCR" | "HYBRID") {
  return method === "OCR"
    ? ("PRIVATE_PDF_OCR" as const)
    : method === "HYBRID"
      ? ("PRIVATE_PDF_HYBRID" as const)
      : ("PRIVATE_PDF_NATIVE" as const);
}

function sourceReference(title: string, start: number, end: number) {
  return `${title} · ${end > start ? `pp. ${start}–${end}` : `p. ${start}`}`;
}

async function spellSlug(transaction: Prisma.TransactionClient, name: string) {
  const base = slugify(name) || "spell";
  let value = base;
  let suffix = 2;
  while (await transaction.spell.findUnique({ where: { slug: value }, select: { id: true } }))
    value = `${base}-${suffix++}`;
  return value;
}

async function itemSlug(transaction: Prisma.TransactionClient, name: string) {
  const base = slugify(name) || "magic-item";
  let value = base;
  let suffix = 2;
  while (await transaction.magicItem.findUnique({ where: { slug: value }, select: { id: true } }))
    value = `${base}-${suffix++}`;
  return value;
}

async function refreshSpellJob(transaction: Prisma.TransactionClient, jobId: string) {
  const [importedCandidates, pending] = await Promise.all([
    transaction.spellImportCandidate.count({ where: { importJobId: jobId, status: "IMPORTED" } }),
    transaction.spellImportCandidate.count({
      where: {
        importJobId: jobId,
        status: { in: ["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"] },
      },
    }),
  ]);
  await transaction.importJob.update({
    where: { id: jobId },
    data: {
      importedCandidates,
      status: pending ? "REVIEW_REQUIRED" : "COMPLETED",
      completedAt: pending ? undefined : new Date(),
    },
  });
}

async function refreshItemJob(transaction: Prisma.TransactionClient, jobId: string) {
  const [importedCandidates, pending] = await Promise.all([
    transaction.magicItemImportCandidate.count({
      where: { importJobId: jobId, status: "IMPORTED" },
    }),
    transaction.magicItemImportCandidate.count({
      where: {
        importJobId: jobId,
        status: { in: ["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"] },
      },
    }),
  ]);
  await transaction.importJob.update({
    where: { id: jobId },
    data: {
      importedCandidates,
      status: pending ? "REVIEW_REQUIRED" : "COMPLETED",
      completedAt: pending ? undefined : new Date(),
    },
  });
}

export async function importSpellCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateSpellData,
  resolution?: DuplicateResolution,
) {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.spellImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateSpell: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Spell import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status))
      throw new Error("This candidate has already been resolved.");
    if (candidate.duplicateSpellId && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");
    if (resolution === "SKIP") {
      await transaction.spellImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshSpellJob(transaction, candidate.importJobId);
      return { jobId: candidate.importJobId, entityId: null };
    }
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!book) throw new Error("The candidate source book no longer exists.");
    const data =
      parsedData ?? candidateSpellSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const validation = validateSpellCandidateData(data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateSpellId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);
    const reference = sourceReference(
      book.title,
      candidate.sourcePageStart,
      candidate.sourcePageEnd,
    );
    const attach = async (spellId: string) => {
      const source = {
        spellId,
        sourceBookId: book.id,
        sourceDocumentId: candidate.importJob.sourceDocument.id,
        pageStart: candidate.sourcePageStart,
        pageEnd: candidate.sourcePageEnd,
        ruleset: book.ruleset,
        importMethod: importMethod(candidate.extractionMethod),
      };
      if (!(await transaction.spellSource.findFirst({ where: source, select: { id: true } })))
        await transaction.spellSource.create({ data: source });
    };
    const duplicate = candidate.duplicateSpell;
    let entityId: string;
    if (duplicate && resolution === "ADD_SOURCE") {
      entityId = duplicate.id;
      await attach(entityId);
    } else if (duplicate && resolution === "REPLACE") {
      if (duplicate.sourceType === "SRD_5_1") throw new Error("SRD records cannot be replaced.");
      entityId = duplicate.id;
      const { slug, sourceType, ...update } = importableSpellData(data, reference);
      void slug;
      void sourceType;
      await transaction.spell.update({
        where: { id: entityId },
        data: { ...update, ruleset: book.ruleset },
      });
      await attach(entityId);
    } else {
      const create = importableSpellData(data, reference);
      entityId = (
        await transaction.spell.create({
          data: { ...create, slug: await spellSlug(transaction, data.name), ruleset: book.ruleset },
        })
      ).id;
      await attach(entityId);
    }
    await transaction.spellImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedSpellId: entityId,
      },
    });
    await refreshSpellJob(transaction, candidate.importJobId);
    return { jobId: candidate.importJobId, entityId };
  });
}

export async function importMagicItemCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateMagicItemData,
  resolution?: DuplicateResolution,
) {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.magicItemImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateMagicItem: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Magic item import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status))
      throw new Error("This candidate has already been resolved.");
    if (candidate.duplicateMagicItemId && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");
    if (resolution === "SKIP") {
      await transaction.magicItemImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshItemJob(transaction, candidate.importJobId);
      return { jobId: candidate.importJobId, entityId: null };
    }
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!book) throw new Error("The candidate source book no longer exists.");
    const data =
      parsedData ?? candidateMagicItemSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const validation = validateMagicItemCandidateData(data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateMagicItemId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);
    const reference = sourceReference(
      book.title,
      candidate.sourcePageStart,
      candidate.sourcePageEnd,
    );
    const attach = async (magicItemId: string) => {
      const source = {
        magicItemId,
        sourceBookId: book.id,
        sourceDocumentId: candidate.importJob.sourceDocument.id,
        pageStart: candidate.sourcePageStart,
        pageEnd: candidate.sourcePageEnd,
        ruleset: book.ruleset,
        importMethod: importMethod(candidate.extractionMethod),
      };
      if (!(await transaction.magicItemSource.findFirst({ where: source, select: { id: true } })))
        await transaction.magicItemSource.create({ data: source });
    };
    const duplicate = candidate.duplicateMagicItem;
    let entityId: string;
    if (duplicate && resolution === "ADD_SOURCE") {
      entityId = duplicate.id;
      await attach(entityId);
    } else if (duplicate && resolution === "REPLACE") {
      if (duplicate.sourceType === "SRD_5_1") throw new Error("SRD records cannot be replaced.");
      entityId = duplicate.id;
      const { slug, sourceType, ...update } = importableMagicItemData(data, reference);
      void slug;
      void sourceType;
      await transaction.magicItem.update({
        where: { id: entityId },
        data: { ...update, ruleset: book.ruleset },
      });
      await attach(entityId);
    } else {
      const create = importableMagicItemData(data, reference);
      entityId = (
        await transaction.magicItem.create({
          data: { ...create, slug: await itemSlug(transaction, data.name), ruleset: book.ruleset },
        })
      ).id;
      await attach(entityId);
    }
    await transaction.magicItemImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedMagicItemId: entityId,
      },
    });
    await refreshItemJob(transaction, candidate.importJobId);
    return { jobId: candidate.importJobId, entityId };
  });
}

export async function importHighConfidenceContentCandidates(
  client: DatabaseClient,
  jobId: string,
  type: "SPELL_PDF" | "MAGIC_ITEM_PDF",
) {
  const job = await client.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  const book = job?.sourceDocument.sourceBook;
  if (!job || !book) return 0;
  const candidates =
    type === "SPELL_PDF"
      ? await client.spellImportCandidate.findMany({
          where: {
            importJobId: jobId,
            confidenceLevel: "HIGH",
            status: "PARSED",
            duplicateSpellId: null,
          },
          orderBy: { sourcePageStart: "asc" },
        })
      : await client.magicItemImportCandidate.findMany({
          where: {
            importJobId: jobId,
            confidenceLevel: "HIGH",
            status: "PARSED",
            duplicateMagicItemId: null,
          },
          orderBy: { sourcePageStart: "asc" },
        });
  let imported = 0;
  for (const candidate of candidates) {
    if (type === "SPELL_PDF") {
      const parsed = candidateSpellSchema.safeParse(candidate.reviewedData ?? candidate.parsedData);
      if (!parsed.success) continue;
      const validation = validateSpellCandidateData(parsed.data, {
        ruleset: book.ruleset,
        privateImport: true,
        sourceBookId: book.id,
        sourceDocumentId: job.sourceDocument.id,
        sourcePageStart: candidate.sourcePageStart,
        sourcePageEnd: candidate.sourcePageEnd,
        sourcePageCount: job.sourceDocument.pageCount,
      });
      if (
        !isBulkImportable({
          confidenceLevel: candidate.confidenceLevel,
          status: candidate.status,
          hasDuplicate: false,
          validation,
        })
      )
        continue;
      await importSpellCandidate(client, candidate.id, parsed.data);
    } else {
      const parsed = candidateMagicItemSchema.safeParse(
        candidate.reviewedData ?? candidate.parsedData,
      );
      if (!parsed.success) continue;
      const validation = validateMagicItemCandidateData(parsed.data, {
        ruleset: book.ruleset,
        privateImport: true,
        sourceBookId: book.id,
        sourceDocumentId: job.sourceDocument.id,
        sourcePageStart: candidate.sourcePageStart,
        sourcePageEnd: candidate.sourcePageEnd,
        sourcePageCount: job.sourceDocument.pageCount,
      });
      if (
        !isBulkImportable({
          confidenceLevel: candidate.confidenceLevel,
          status: candidate.status,
          hasDuplicate: false,
          validation,
        })
      )
        continue;
      await importMagicItemCandidate(client, candidate.id, parsed.data);
    }
    imported += 1;
  }
  return imported;
}
