import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { slugify } from "../../domain/monster";
import { candidateMonsterSchema, type CandidateMonsterData } from "./schemas";
import { importableMonsterData } from "./monster-data";
import {
  assertCanApprove,
  isBulkImportable,
  legacyIssueBuckets,
  validateMonsterCandidate,
} from "./validation";

export type DuplicateResolution = "ADD_SOURCE" | "KEEP_SEPARATE" | "REPLACE" | "SKIP";
type DatabaseClient = PrismaClient;

function importMethod(method: "NATIVE" | "OCR" | "HYBRID") {
  if (method === "OCR") return "PRIVATE_PDF_OCR" as const;
  if (method === "HYBRID") return "PRIVATE_PDF_HYBRID" as const;
  return "PRIVATE_PDF_NATIVE" as const;
}

async function availableSlug(transaction: Prisma.TransactionClient, name: string): Promise<string> {
  const base = slugify(name) || "monster";
  let slug = base;
  let suffix = 2;
  while (await transaction.monster.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${base}-${suffix++}`;
  }
  return slug;
}

async function attachSource(
  transaction: Prisma.TransactionClient,
  monsterId: string,
  candidate: {
    sourcePageStart: number;
    sourcePageEnd: number;
    extractionMethod: "NATIVE" | "OCR" | "HYBRID";
    importJob: {
      sourceDocument: {
        id: string;
        sourceBook: { id: string; ruleset: "DND_5E_2014" | "DND_5E_2024" | "OTHER" } | null;
      };
    };
  },
) {
  const sourceBook = candidate.importJob.sourceDocument.sourceBook;
  if (!sourceBook) throw new Error("The candidate source book no longer exists.");
  const source = {
    monsterId,
    sourceBookId: sourceBook.id,
    sourceDocumentId: candidate.importJob.sourceDocument.id,
    pageStart: candidate.sourcePageStart,
    pageEnd: candidate.sourcePageEnd,
    ruleset: sourceBook.ruleset,
    importMethod: importMethod(candidate.extractionMethod),
  };
  const existing = await transaction.monsterSource.findFirst({
    where: source,
    select: { id: true },
  });
  if (!existing) await transaction.monsterSource.create({ data: source });
}

async function refreshJobSummary(transaction: Prisma.TransactionClient, jobId: string) {
  const [importedCandidates, pendingCandidates] = await Promise.all([
    transaction.monsterImportCandidate.count({ where: { importJobId: jobId, status: "IMPORTED" } }),
    transaction.monsterImportCandidate.count({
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
      status: pendingCandidates === 0 ? "COMPLETED" : "REVIEW_REQUIRED",
      completedAt: pendingCandidates === 0 ? new Date() : undefined,
    },
  });
}

export async function importMonsterCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateMonsterData,
  resolution?: DuplicateResolution,
): Promise<{ jobId: string; monsterId: string | null }> {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.monsterImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateMonster: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status)) {
      throw new Error("This candidate has already been resolved.");
    }
    if (candidate.duplicateMonsterId && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");

    if (resolution === "SKIP") {
      await transaction.monsterImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshJobSummary(transaction, candidate.importJobId);
      return { jobId: candidate.importJobId, monsterId: null };
    }

    const sourceBook = candidate.importJob.sourceDocument.sourceBook;
    if (!sourceBook) throw new Error("The candidate source book no longer exists.");
    const data =
      parsedData ?? candidateMonsterSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const validation = validateMonsterCandidate(data, {
      ruleset: sourceBook.ruleset,
      privateImport: true,
      sourceBookId: sourceBook.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateMonsterId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);

    const sourceReference = `${sourceBook.title} · p. ${candidate.sourcePageStart}`;
    const duplicate = candidate.duplicateMonster;

    let monsterId: string;
    if (duplicate && resolution === "ADD_SOURCE") {
      monsterId = duplicate.id;
      await attachSource(transaction, monsterId, candidate);
    } else if (duplicate && resolution === "REPLACE") {
      if (duplicate.sourceType === "SRD_5_1") {
        throw new Error(
          "SRD records cannot be replaced. Add the source, keep a separate monster, or skip it.",
        );
      }
      monsterId = duplicate.id;
      const replacement = importableMonsterData(data, sourceReference);
      const { slug, sourceType, ...update } = replacement;
      void slug;
      void sourceType;
      await transaction.monster.update({
        where: { id: monsterId },
        data: { ...update, ruleset: sourceBook.ruleset },
      });
      await attachSource(transaction, monsterId, candidate);
    } else {
      const create = importableMonsterData(data, sourceReference);
      monsterId = (
        await transaction.monster.create({
          data: {
            ...create,
            slug: await availableSlug(transaction, data.name),
            ruleset: sourceBook.ruleset,
          },
        })
      ).id;
      await attachSource(transaction, monsterId, candidate);
    }

    await transaction.monsterImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedMonsterId: monsterId,
      },
    });
    await refreshJobSummary(transaction, candidate.importJobId);
    return { jobId: candidate.importJobId, monsterId };
  });
}

export async function importHighConfidenceCandidates(
  client: DatabaseClient,
  jobId: string,
): Promise<number> {
  const candidates = await client.monsterImportCandidate.findMany({
    where: {
      importJobId: jobId,
      confidenceLevel: "HIGH",
      status: "PARSED",
      duplicateMonsterId: null,
    },
    include: { importJob: { include: { sourceDocument: { include: { sourceBook: true } } } } },
    orderBy: { sourcePageStart: "asc" },
  });
  let imported = 0;
  for (const candidate of candidates) {
    const data = candidateMonsterSchema.safeParse(candidate.reviewedData ?? candidate.parsedData);
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!data.success || !book) continue;
    const validation = validateMonsterCandidate(data.data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
    });
    if (
      !isBulkImportable({
        confidenceLevel: candidate.confidenceLevel,
        status: candidate.status,
        hasDuplicate: Boolean(candidate.duplicateMonsterId),
        validation,
      })
    )
      continue;
    await importMonsterCandidate(client, candidate.id, data.data, "KEEP_SEPARATE");
    imported += 1;
  }
  return imported;
}
