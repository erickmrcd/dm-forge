import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { appendFile, mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ImportJob, ImportJobStatus, Prisma } from "../../generated/prisma/client";
import { ensureAppDirectories, isPackagedRuntime, resolveAppPaths } from "../../lib/app-paths";
import { prisma } from "../../lib/prisma";
import { reconcileStalePdfImportJobs } from "./job-control";
import {
  ACTIVE_IMPORT_STATUSES,
  pdfImportMaxConcurrency,
  pdfImportPersistenceTimeoutMs,
} from "./job-policy";
import { importPipelineFailureCode } from "./import-errors";
import { normalizedMonsterName } from "./monster-data";
import { normalizedImportProgress } from "./progress-counters";
import { relevantHierarchyDuplicateId, uniqueDuplicateId } from "./candidate-status";
import { workerResultSchema, type WorkerResult } from "./schemas";
import { ensurePrivateStorage, jobStorageDirectory, resolvePrivatePath } from "./storage";
import {
  candidateStatusForValidation,
  legacyIssueBuckets,
  mergeValidationIssues,
  validateCandidateData,
  type ValidationResult,
} from "./validation";
import { resolvePdfWorkerInvocation } from "./worker-runtime";
import { markdownReuseArguments, readJobMarkdownArtifact } from "./markdown-document";

const ACTIVE_STAGES = new Set<ImportJobStatus>(ACTIVE_IMPORT_STATUSES);
const TERMINAL_STATUSES: ImportJobStatus[] = ["FAILED", "INTERRUPTED", "CANCELLED", "COMPLETED"];
const REUSE_SOURCE_READY_STATUSES: ImportJobStatus[] = ["REVIEW_REQUIRED", ...TERMINAL_STATUSES];
const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function persistWorkerResult<T>(
  action: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(action, { timeout: pdfImportPersistenceTimeoutMs() });
}

function logValidationIssues(
  jobId: string,
  candidateId: string,
  contentType: WorkerResult["contentType"],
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

function workerContentType(type: ImportJob["type"]) {
  if (type === "SPELL_PDF") return "SPELLS" as const;
  if (type === "MAGIC_ITEM_PDF") return "MAGIC_ITEMS" as const;
  if (type === "CHARACTER_CLASS_PDF") return "CHARACTER_CLASSES" as const;
  if (type === "FEAT_PDF") return "FEATS" as const;
  if (type === "SPECIES_PDF") return "SPECIES" as const;
  if (type === "BACKGROUND_PDF") return "BACKGROUNDS" as const;
  return "MONSTERS" as const;
}

function candidateName(parsed: WorkerResult["candidates"][number]["parsedData"]): string {
  if ("candidateKind" in parsed) {
    if (parsed.candidateKind === "CLASS" || parsed.candidateKind === "SPECIES") return parsed.name;
    if (parsed.candidateKind === "SUBCLASS") return parsed.subclass.name;
    return parsed.variant.name;
  }
  return parsed.name;
}

function candidateParentName(
  parsed: WorkerResult["candidates"][number]["parsedData"],
): string | null {
  return "candidateKind" in parsed && parsed.candidateKind === "SUBCLASS"
    ? parsed.parentClassName
    : null;
}

function candidateParentSpeciesName(
  parsed: WorkerResult["candidates"][number]["parsedData"],
): string | null {
  return "candidateKind" in parsed && parsed.candidateKind === "VARIANT"
    ? parsed.parentSpeciesName
    : null;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

async function synchronizeProgress(jobId: string, progressPath: string): Promise<void> {
  let value: Record<string, unknown> = {};
  try {
    value = JSON.parse(await readFile(progressPath, "utf8")) as Record<string, unknown>;
  } catch {
    // A heartbeat is still useful while the worker is between atomic progress writes.
  }
  const stage = typeof value.stage === "string" ? (value.stage as ImportJobStatus) : undefined;
  const status = stage && ACTIVE_STAGES.has(stage) ? stage : undefined;
  const counters = normalizedImportProgress(value);
  await prisma.importJob.updateMany({
    where: { id: jobId, status: { notIn: TERMINAL_STATUSES } },
    data: {
      status,
      ...counters,
      lastHeartbeatAt: new Date(),
    },
  });
}

function workerError(errorPath: string, fallback: string): string {
  try {
    const value = JSON.parse(readFileSync(errorPath, "utf8")) as { error?: unknown };
    return typeof value.error === "string" ? value.error : fallback;
  } catch {
    return fallback;
  }
}

async function recordUnexpectedJobFailure(jobId: string, error: unknown): Promise<void> {
  const code = importPipelineFailureCode(error);
  const errorType = error instanceof Error ? error.name : "UnknownError";
  const databaseCode =
    typeof error === "object" && error && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  const message =
    error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 2_000) : "Unknown error";
  const diagnostic = `job=${jobId} stage=persist error=${errorType} code=${code}${databaseCode ? ` databaseCode=${databaseCode}` : ""} message=${JSON.stringify(message)}`;
  console.error(diagnostic);
  try {
    const appPaths = resolveAppPaths();
    await ensureAppDirectories(appPaths);
    await appendFile(
      path.join(appPaths.logs, "pdf-worker.log"),
      `${new Date().toISOString()} ERROR ${diagnostic}\n`,
      "utf8",
    );
  } catch (logError) {
    console.error(`job=${jobId} stage=persist-log error=${String(logError)}`);
  }
  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    select: { sourceDocumentId: true },
  });
  if (!job) return;
  const now = new Date();
  await prisma.$transaction([
    prisma.importJob.updateMany({
      where: { id: jobId, status: { notIn: TERMINAL_STATUSES } },
      data: {
        status: "FAILED",
        completedAt: now,
        lastHeartbeatAt: now,
        errorMessage: `${code}: The import pipeline could not persist the worker result. Retry the job and inspect the private worker log.`,
      },
    }),
    prisma.sourceDocument.updateMany({
      where: { id: job.sourceDocumentId, processingStatus: "PROCESSING" },
      data: { processingStatus: "FAILED" },
    }),
  ]);
}

export async function processPdfImportJob(jobId: string): Promise<void> {
  const appPaths = resolveAppPaths();
  await ensureAppDirectories(appPaths);
  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  if (!job || job.status !== "QUEUED") return;
  const sourceBook = job.sourceDocument.sourceBook;
  if (!sourceBook) throw new Error("The import document has no source book.");
  const sourceRuleset = sourceBook.ruleset;

  const documentPath = resolvePrivatePath(job.sourceDocument.storagePath);
  const outputDirectory = jobStorageDirectory(job.id);
  await mkdir(outputDirectory, { recursive: true });
  const progressPath = path.join(outputDirectory, "progress.json");
  const resultPath = path.join(outputDirectory, "result.json");
  const errorPath = path.join(outputDirectory, "error.json");
  const cancelPath = path.join(outputDirectory, "cancel.requested");
  const logPath = path.join(appPaths.logs, "pdf-worker.log");
  const startedAt = new Date();
  let reuseArguments: string[] = [];
  try {
    if (job.reuseExtraction) {
      reuseArguments = await markdownReuseArguments(
        job.sourceDocument.markdownPath,
        job.retryOfJobId,
      );
    }
  } catch (error) {
    await prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        startedAt,
        completedAt: new Date(),
        lastHeartbeatAt: new Date(),
        errorMessage:
          error instanceof Error ? error.message : "The saved document could not be read.",
      },
    });
    return;
  }
  const invocation = await resolvePdfWorkerInvocation();

  await prisma.$transaction([
    prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: "ANALYZING",
        startedAt,
        completedAt: null,
        interruptedAt: null,
        cancelledAt: null,
        lastHeartbeatAt: startedAt,
        errorMessage: null,
      },
    }),
    prisma.sourceDocument.update({
      where: { id: job.sourceDocumentId },
      data: { processingStatus: "PROCESSING" },
    }),
  ]);

  const timeoutSeconds = Math.max(5, Number(process.env.PDF_PAGE_TIMEOUT_SECONDS ?? 60));
  const workerArguments = [
    ...invocation.prefixArguments,
    "--document",
    documentPath,
    "--job",
    job.id,
    "--output",
    outputDirectory,
    "--language",
    job.ocrLanguage,
    "--timeout",
    String(timeoutSeconds),
    "--cancel-file",
    cancelPath,
    "--content-type",
    workerContentType(job.type),
    "--title",
    job.sourceDocument.title,
    "--source-document-id",
    job.sourceDocumentId,
    ...reuseArguments,
  ];
  if (process.env.PDF_IMPORT_DEBUG?.toLowerCase() === "true") workerArguments.push("--debug");
  const log = await open(logPath, "a");
  const worker = spawn(/* turbopackIgnore: true */ invocation.command, workerArguments, {
    cwd: invocation.cwd,
    env: invocation.env,
    stdio: ["ignore", log.fd, log.fd],
    windowsHide: true,
  });

  const maximumMinutes = Math.max(1, Number(process.env.PDF_JOB_TIMEOUT_MINUTES ?? 120));
  let timedOut = false;
  let workerFinished = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    worker.kill();
  }, maximumMinutes * 60_000);
  const exit = new Promise<number>((resolve) => {
    worker.once("error", () => {
      workerFinished = true;
      resolve(-1);
    });
    worker.once("exit", (code) => {
      workerFinished = true;
      resolve(code ?? -1);
    });
  });
  let exitCode: number;
  try {
    while (!workerFinished && !worker.killed) {
      await delay(750);
      await synchronizeProgress(job.id, progressPath);
      const state = await prisma.importJob.findUnique({
        where: { id: job.id },
        select: { status: true },
      });
      if (state?.status === "CANCELLED") await writeFile(cancelPath, "cancelled", "utf8");
    }
    exitCode = await exit;
  } finally {
    clearTimeout(timeout);
    if (!workerFinished) worker.kill();
    await log.close();
  }

  // Persist extraction independently of candidate parsing and validation. Each job keeps its
  // immutable Markdown snapshot; a retry never overwrites the document used by prior reviews.
  const artifact = await readJobMarkdownArtifact(job.id);
  if (
    artifact &&
    (artifact.metadata.extractionStatus !== "FAILED" || !job.sourceDocument.markdownPath)
  ) {
    if (
      artifact.metadata.sourceDocumentId &&
      artifact.metadata.sourceDocumentId !== job.sourceDocumentId
    ) {
      throw new Error("Markdown source document identifier mismatch.");
    }
    await prisma.sourceDocument.updateMany({
      where: { id: job.sourceDocumentId, deletedAt: null },
      data: {
        markdownPath: artifact.markdownPath,
        markdownMetadata: artifact.metadata,
        pageCount: artifact.metadata.pageCount,
      },
    });
  }

  const persisted = await prisma.importJob.findUnique({
    where: { id: job.id },
    select: { status: true },
  });
  if (persisted?.status === "CANCELLED") {
    await prisma.$transaction([
      prisma.importJob.update({
        where: { id: job.id },
        data: { completedAt: new Date(), lastHeartbeatAt: new Date() },
      }),
      prisma.sourceDocument.update({
        where: { id: job.sourceDocumentId },
        data: { processingStatus: "STORED" },
      }),
    ]);
    return;
  }

  if (exitCode !== 0) {
    const message = workerError(
      errorPath,
      timedOut
        ? `PDF processing exceeded the configured ${maximumMinutes} minute job limit.`
        : `PDF worker exited with code ${exitCode}.`,
    );
    await prisma.$transaction([
      prisma.importJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          completedAt: new Date(),
          lastHeartbeatAt: new Date(),
          errorMessage: message,
        },
      }),
      prisma.sourceDocument.update({
        where: { id: job.sourceDocumentId },
        data: { processingStatus: "FAILED" },
      }),
    ]);
    return;
  }

  const result = workerResultSchema.parse(JSON.parse(await readFile(resultPath, "utf8")));
  if (result.jobId !== job.id) throw new Error("Worker result job identifier mismatch.");
  const expectedContentType = workerContentType(job.type);
  if (result.contentType !== expectedContentType) {
    throw new Error("Worker result content type mismatch.");
  }
  const names = [
    ...new Set(
      result.candidates
        .map((candidate) => normalizedMonsterName(candidateName(candidate.parsedData)))
        .filter(Boolean),
    ),
  ];
  const duplicates =
    job.type === "SPELL_PDF"
      ? await prisma.spell.findMany({
          where: { normalizedName: { in: names }, ruleset: sourceRuleset },
          select: { id: true, normalizedName: true },
        })
      : job.type === "MAGIC_ITEM_PDF"
        ? await prisma.magicItem.findMany({
            where: {
              normalizedName: { in: names },
              ruleset: sourceRuleset,
            },
            select: { id: true, normalizedName: true },
          })
        : job.type === "FEAT_PDF"
          ? await prisma.feat.findMany({
              where: {
                normalizedName: { in: names },
                ruleset: sourceRuleset,
              },
              select: { id: true, normalizedName: true },
            })
          : job.type === "CHARACTER_CLASS_PDF"
            ? await prisma.characterClass.findMany({
                where: {
                  normalizedName: {
                    in: [
                      ...names,
                      ...result.candidates
                        .map((candidate) => candidateParentName(candidate.parsedData))
                        .filter((name): name is string => Boolean(name))
                        .map(normalizedMonsterName),
                    ],
                  },
                  ruleset: sourceRuleset,
                },
                select: { id: true, normalizedName: true },
              })
            : job.type === "SPECIES_PDF"
              ? await prisma.species.findMany({
                  where: {
                    normalizedName: {
                      in: [
                        ...names,
                        ...result.candidates
                          .map((candidate) => candidateParentSpeciesName(candidate.parsedData))
                          .filter((name): name is string => Boolean(name))
                          .map(normalizedMonsterName),
                      ],
                    },
                    ruleset: sourceRuleset,
                  },
                  select: { id: true, normalizedName: true },
                })
              : job.type === "BACKGROUND_PDF"
                ? await prisma.background.findMany({
                    where: {
                      normalizedName: { in: names },
                      ruleset: sourceRuleset,
                    },
                    select: { id: true, normalizedName: true },
                  })
                : await prisma.monster.findMany({
                    where: {
                      normalizedName: { in: names },
                      ruleset: sourceRuleset,
                    },
                    select: { id: true, normalizedName: true },
                  });
  const duplicateIdsByName = new Map<string, string[]>();
  for (const duplicate of duplicates) {
    const ids = duplicateIdsByName.get(duplicate.normalizedName) ?? [];
    ids.push(duplicate.id);
    duplicateIdsByName.set(duplicate.normalizedName, ids);
  }

  await persistWorkerResult(async (transaction) => {
    if (job.type === "SPELL_PDF") {
      await transaction.spellImportCandidate.deleteMany({ where: { importJobId: job.id } });
    } else if (job.type === "MAGIC_ITEM_PDF") {
      await transaction.magicItemImportCandidate.deleteMany({ where: { importJobId: job.id } });
    } else if (job.type === "CHARACTER_CLASS_PDF") {
      await transaction.classImportCandidate.deleteMany({ where: { importJobId: job.id } });
    } else if (job.type === "FEAT_PDF") {
      await transaction.featImportCandidate.deleteMany({ where: { importJobId: job.id } });
    } else if (job.type === "SPECIES_PDF") {
      await transaction.speciesImportCandidate.deleteMany({ where: { importJobId: job.id } });
    } else if (job.type === "BACKGROUND_PDF") {
      await transaction.backgroundImportCandidate.deleteMany({ where: { importJobId: job.id } });
    } else {
      await transaction.monsterImportCandidate.deleteMany({ where: { importJobId: job.id } });
    }
    for (const candidate of result.candidates) {
      const duplicateMatches =
        duplicateIdsByName.get(normalizedMonsterName(candidateName(candidate.parsedData))) ?? [];
      const duplicateId = uniqueDuplicateId(duplicateMatches);
      const duplicateWarnings =
        duplicateMatches.length > 1
          ? [
              {
                severity: "WARNING",
                field: "name",
                code: "AMBIGUOUS_DUPLICATE",
                message:
                  "More than one existing entry has this normalized name and ruleset; no overwrite or source attachment was selected automatically.",
              },
            ]
          : [];
      const data = {
        importJobId: job.id,
        sourcePageStart: candidate.sourcePageStart,
        sourcePageEnd: candidate.sourcePageEnd,
        extractionMethod: candidate.extractionMethod,
        rawText: candidate.rawText,
        sourceFragments: candidate.sourceFragments as Prisma.InputJsonValue,
        parsedData: candidate.parsedData as Prisma.InputJsonValue,
        fieldConfidence: candidate.fieldConfidence,
        confidence: candidate.confidence,
        confidenceLevel: candidate.confidenceLevel,
        continuationConfidence: candidate.continuationConfidence,
        status: candidate.status,
        validationErrors: candidate.validationErrors,
        warnings: candidate.warnings,
        parserVersion: result.parserVersion,
      };
      const candidateValidation = (
        duplicate: boolean,
        parentEntityResolved = true,
        additionalIssues: unknown = [],
      ): ValidationResult & { validatorFailed?: true } => {
        try {
          return mergeValidationIssues(
            validateCandidateData(result.contentType, candidate.parsedData, {
              ruleset: sourceRuleset,
              privateImport: true,
              sourceBookId: sourceBook.id,
              sourceDocumentId: job.sourceDocument.id,
              sourcePageStart: candidate.sourcePageStart,
              sourcePageEnd: candidate.sourcePageEnd,
              sourcePageCount: job.sourceDocument.pageCount,
              duplicate,
              parentEntityResolved,
            }).issues,
            candidate.validationErrors,
            candidate.warnings,
            additionalIssues,
          );
        } catch {
          return {
            ...mergeValidationIssues(
              candidate.validationErrors,
              candidate.warnings,
              additionalIssues,
              [
                {
                  severity: "ERROR",
                  code: "VALIDATOR_EXCEPTION",
                  field: "candidate",
                  message:
                    "Candidate validation failed unexpectedly; review or retry this candidate.",
                },
              ],
            ),
            validatorFailed: true,
          };
        }
      };
      const validationData = (validation: ReturnType<typeof candidateValidation>) => {
        const legacy = legacyIssueBuckets(validation);
        return {
          status:
            candidate.status === "FAILED" || validation.validatorFailed
              ? ("FAILED" as const)
              : candidateStatusForValidation(validation, candidate.confidenceLevel),
          validationIssues: validation.issues as Prisma.InputJsonValue,
          validatedAt: new Date(),
          validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
          warnings: legacy.warnings as Prisma.InputJsonValue,
        };
      };
      if (job.type === "SPELL_PDF") {
        const validation = candidateValidation(Boolean(duplicateId), true, duplicateWarnings);
        const saved = await transaction.spellImportCandidate.create({
          data: {
            ...data,
            ...validationData(validation),
            duplicateSpellId: duplicateId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      } else if (job.type === "MAGIC_ITEM_PDF") {
        const validation = candidateValidation(Boolean(duplicateId), true, duplicateWarnings);
        const saved = await transaction.magicItemImportCandidate.create({
          data: {
            ...data,
            ...validationData(validation),
            duplicateMagicItemId: duplicateId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      } else if (job.type === "FEAT_PDF") {
        const validation = candidateValidation(Boolean(duplicateId), true, duplicateWarnings);
        const saved = await transaction.featImportCandidate.create({
          data: {
            ...data,
            ...validationData(validation),
            duplicateFeatId: duplicateId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      } else if (job.type === "CHARACTER_CLASS_PDF") {
        if (!("candidateKind" in candidate.parsedData)) {
          throw new Error("Character-class job returned an incompatible candidate.");
        }
        const classData = candidate.parsedData;
        const isClass = classData.candidateKind === "CLASS";
        const parentName = candidateParentName(classData);
        const parentMatches = parentName
          ? duplicates.filter((item) => item.normalizedName === normalizedMonsterName(parentName))
          : [];
        const matchedParentClassId =
          parentMatches.length === 1 ? parentMatches.at(0)?.id : undefined;
        const subclassName =
          classData.candidateKind === "SUBCLASS" ? classData.subclass.name : undefined;
        const duplicateSubclass =
          matchedParentClassId && subclassName
            ? await transaction.subclass.findFirst({
                where: {
                  classId: matchedParentClassId,
                  normalizedName: normalizedMonsterName(subclassName),
                  ruleset: sourceRuleset,
                },
                select: { id: true },
              })
            : null;
        const relationshipWarnings =
          !isClass && parentMatches.length !== 1
            ? [
                {
                  severity: "WARNING",
                  field: "parentClassName",
                  code: parentMatches.length ? "AMBIGUOUS_PARENT" : "PARENT_NOT_FOUND",
                  message: parentMatches.length
                    ? "More than one parent class matches; select the parent during review."
                    : "The parent class was not found; select it during review.",
                },
              ]
            : [];
        const relevantDuplicateId = relevantHierarchyDuplicateId(
          classData.candidateKind,
          duplicateId,
          duplicateSubclass?.id,
        );
        const additionalIssues = [...(isClass ? duplicateWarnings : []), ...relationshipWarnings];
        const validation = candidateValidation(
          Boolean(relevantDuplicateId),
          isClass || Boolean(matchedParentClassId),
          additionalIssues,
        );
        const saved = await transaction.classImportCandidate.create({
          data: {
            ...data,
            candidateKind: classData.candidateKind,
            ...validationData(validation),
            duplicateClassId: isClass ? duplicateId : undefined,
            duplicateSubclassId: duplicateSubclass?.id,
            matchedParentClassId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      } else if (job.type === "SPECIES_PDF") {
        if (!("candidateKind" in candidate.parsedData))
          throw new Error("Species job returned an incompatible candidate.");
        const speciesData = candidate.parsedData;
        if (speciesData.candidateKind !== "SPECIES" && speciesData.candidateKind !== "VARIANT")
          throw new Error("Species job returned an incompatible candidate kind.");
        const isSpecies = speciesData.candidateKind === "SPECIES";
        const parentName = candidateParentSpeciesName(speciesData);
        const parentMatches = parentName
          ? duplicates.filter((item) => item.normalizedName === normalizedMonsterName(parentName))
          : [];
        const matchedParentSpeciesId =
          parentMatches.length === 1 ? parentMatches.at(0)?.id : undefined;
        const variantName =
          speciesData.candidateKind === "VARIANT" ? speciesData.variant.name : undefined;
        const duplicateVariant =
          matchedParentSpeciesId && variantName
            ? await transaction.speciesVariant.findFirst({
                where: {
                  speciesId: matchedParentSpeciesId,
                  normalizedName: normalizedMonsterName(variantName),
                  ruleset: sourceRuleset,
                },
                select: { id: true },
              })
            : null;
        const relationshipWarnings =
          !isSpecies && parentMatches.length !== 1
            ? [
                {
                  severity: "WARNING",
                  field: "parentSpeciesName",
                  code: parentMatches.length ? "AMBIGUOUS_PARENT" : "PARENT_NOT_FOUND",
                  message: parentMatches.length
                    ? "More than one parent Species matches; select the parent during review."
                    : "The parent Species was not found; select it during review.",
                },
              ]
            : [];
        const relevantDuplicateId = relevantHierarchyDuplicateId(
          speciesData.candidateKind,
          duplicateId,
          duplicateVariant?.id,
        );
        const additionalIssues = [...(isSpecies ? duplicateWarnings : []), ...relationshipWarnings];
        const validation = candidateValidation(
          Boolean(relevantDuplicateId),
          isSpecies || Boolean(matchedParentSpeciesId),
          additionalIssues,
        );
        const saved = await transaction.speciesImportCandidate.create({
          data: {
            ...data,
            candidateKind: speciesData.candidateKind,
            ...validationData(validation),
            duplicateSpeciesId: isSpecies ? duplicateId : undefined,
            duplicateVariantId: duplicateVariant?.id,
            matchedParentSpeciesId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      } else if (job.type === "BACKGROUND_PDF") {
        if ("candidateKind" in candidate.parsedData)
          throw new Error("Background job returned an incompatible candidate.");
        const originFeatText =
          "originFeatText" in candidate.parsedData ? candidate.parsedData.originFeatText : null;
        const originMatches = originFeatText
          ? await transaction.feat.findMany({
              where: {
                normalizedName: normalizedMonsterName(originFeatText),
                ruleset: sourceRuleset,
              },
              select: { id: true },
              take: 2,
            })
          : [];
        const featWarnings =
          originFeatText && originMatches.length !== 1
            ? [
                {
                  severity: "WARNING",
                  field: "originFeatText",
                  code: originMatches.length ? "AMBIGUOUS_ORIGIN_FEAT" : "ORIGIN_FEAT_NOT_FOUND",
                  message: originMatches.length
                    ? "More than one Origin Feat matches; the text was preserved without a relation."
                    : "The Origin Feat was not found; the text was preserved without creating a Feat.",
                },
              ]
            : [];
        const validation = candidateValidation(Boolean(duplicateId), true, [
          ...duplicateWarnings,
          ...featWarnings,
        ]);
        const saved = await transaction.backgroundImportCandidate.create({
          data: {
            ...data,
            ...validationData(validation),
            duplicateBackgroundId: duplicateId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      } else {
        const validation = candidateValidation(Boolean(duplicateId), true, duplicateWarnings);
        const saved = await transaction.monsterImportCandidate.create({
          data: {
            ...data,
            ...validationData(validation),
            duplicateMonsterId: duplicateId,
          },
        });
        logValidationIssues(job.id, saved.id, result.contentType, validation);
      }
    }
    await transaction.importJob.update({
      where: { id: job.id },
      data: {
        status:
          result.document?.extractionStatus === "FAILED"
            ? "FAILED"
            : result.candidates.length
              ? "REVIEW_REQUIRED"
              : "COMPLETED",
        ...result.stats,
        currentPage: result.stats.processedPages,
        completedAt: new Date(),
        lastHeartbeatAt: new Date(),
        extractorVersion: result.extractorVersion,
        parserVersion: result.parserVersion,
        ocrEngine: result.ocrEngine,
        ocrVersion: result.ocrVersion,
        pageMetadata: result.pages.map((page) => ({
          pageNumber: page.pageNumber,
          extractionMethod: page.extractionMethod,
          ...page.extractionMetadata,
          ...(page.error ? { error: page.error } : {}),
        })) as Prisma.InputJsonValue,
        errorMessage:
          result.document?.extractionStatus === "FAILED"
            ? "No usable document content could be extracted. Inspect the Markdown and page diagnostics."
            : result.pageErrors.length
              ? `${result.pageErrors.length} page(s) could not be processed. Review worker diagnostics.`
              : null,
      },
    });
    await transaction.sourceDocument.update({
      where: { id: job.sourceDocumentId },
      data: {
        processingStatus: result.document?.extractionStatus === "FAILED" ? "FAILED" : "READY",
        pageCount: result.stats.totalPages,
      },
    });
  });
}

async function acquireQueueLock() {
  await ensurePrivateStorage();
  const lockPath = resolvePrivatePath("imports/.queue.lock");
  try {
    const handle = await open(lockPath, "wx");
    await handle.writeFile(`${process.pid}\n${new Date().toISOString()}\n`, "utf8");
    return { handle, lockPath };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    try {
      const information = await stat(lockPath);
      const lockLimit = positiveInteger(process.env.PDF_JOB_TIMEOUT_MINUTES, 120) + 10;
      if (Date.now() - information.mtimeMs > lockLimit * 60_000) {
        await unlink(lockPath);
        const handle = await open(lockPath, "wx");
        await handle.writeFile(`${process.pid}\n${new Date().toISOString()}\n`, "utf8");
        return { handle, lockPath };
      }
    } catch (lockError) {
      if ((lockError as NodeJS.ErrnoException).code !== "ENOENT") return null;
    }
    return null;
  }
}

export async function runPdfImportQueue(preferredJobId?: string): Promise<void> {
  const lock = await acquireQueueLock();
  if (!lock) return;
  try {
    await reconcileStalePdfImportJobs();
    let emptyPolls = 0;
    while (emptyPolls < 2) {
      const active = await prisma.importJob.count({
        where: { status: { in: ACTIVE_IMPORT_STATUSES } },
      });
      const available = Math.max(0, pdfImportMaxConcurrency() - active);
      if (!available) {
        emptyPolls += 1;
        await delay(1_500);
        continue;
      }
      const queued = await prisma.importJob.findMany({
        where: {
          status: "QUEUED",
          OR: [
            { reuseExtraction: false },
            { retryOfJobId: null },
            { retryOfJob: { status: { in: REUSE_SOURCE_READY_STATUSES } } },
          ],
        },
        orderBy: { createdAt: "asc" },
        take: available,
        select: { id: true },
      });
      if (preferredJobId) {
        queued.sort((left, right) =>
          left.id === preferredJobId ? -1 : right.id === preferredJobId ? 1 : 0,
        );
      }
      if (!queued.length) {
        emptyPolls += 1;
        await delay(1_500);
        continue;
      }
      emptyPolls = 0;
      await Promise.all(
        queued.map((queuedJob) =>
          processPdfImportJob(queuedJob.id).catch((error: unknown) =>
            recordUnexpectedJobFailure(queuedJob.id, error),
          ),
        ),
      );
    }
  } finally {
    await lock.handle.close();
    await unlink(lock.lockPath).catch(() => undefined);
  }
}

export function queuePdfImportJob(jobId: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) throw new Error("Invalid import job identifier.");
  if (process.env.PDF_IMPORT_AUTO_START?.trim().toLowerCase() === "false") return;
  const recordFailure = (error: Error) => recordUnexpectedJobFailure(jobId, error);

  if (isPackagedRuntime()) {
    void runPdfImportQueue(jobId).catch((error: unknown) =>
      recordFailure(error instanceof Error ? error : new Error("Unknown queue runner failure.")),
    );
    return;
  }

  const appPaths = resolveAppPaths();
  const script = path.join(appPaths.appRoot, "scripts", "process-pdf-job.ts");
  const child = spawn(process.execPath, ["--import", "tsx", script, jobId], {
    cwd: appPaths.appRoot,
    env: process.env,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.once("error", (error) => {
    void recordFailure(error);
  });
  child.unref();
}
