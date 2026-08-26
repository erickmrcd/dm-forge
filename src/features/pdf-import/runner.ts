import "server-only";

import { createWriteStream, readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import type { ImportJobStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { jobStorageDirectory, resolvePrivatePath } from "./storage";
import { workerResultSchema } from "./schemas";
import { normalizedMonsterName } from "./monster-data";

const ACTIVE_STAGES = new Set<ImportJobStatus>([
  "ANALYZING",
  "EXTRACTING",
  "OCR",
  "DETECTING",
  "PARSING",
  "VALIDATING",
]);

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function synchronizeProgress(jobId: string, progressPath: string): Promise<void> {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(await readFile(progressPath, "utf8")) as Record<string, unknown>;
  } catch {
    return;
  }
  const stage = typeof value.stage === "string" ? (value.stage as ImportJobStatus) : "ANALYZING";
  const status = ACTIVE_STAGES.has(stage) ? stage : "ANALYZING";
  const integer = (key: string) =>
    typeof value[key] === "number" && Number.isInteger(value[key])
      ? (value[key] as number)
      : undefined;
  await prisma.importJob.updateMany({
    where: { id: jobId, status: { notIn: ["FAILED", "CANCELLED", "COMPLETED"] } },
    data: {
      status,
      totalPages: integer("totalPages"),
      processedPages: integer("processedPages"),
      nativePages: integer("nativePages"),
      ocrPages: integer("ocrPages"),
      failedPages: integer("failedPages"),
      detectedCandidates: integer("detectedCandidates"),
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

export async function processPdfImportJob(jobId: string): Promise<void> {
  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  if (!job || job.status !== "QUEUED") return;
  if (!job.sourceDocument.sourceBook) throw new Error("The import document has no source book.");

  const documentPath = resolvePrivatePath(job.sourceDocument.storagePath);
  const outputDirectory = jobStorageDirectory(job.id);
  await mkdir(outputDirectory, { recursive: true });
  const progressPath = path.join(outputDirectory, "progress.json");
  const resultPath = path.join(outputDirectory, "result.json");
  const errorPath = path.join(outputDirectory, "error.json");
  const logPath = path.join(outputDirectory, "worker.log");
  const log = createWriteStream(logPath, { flags: "a" });

  await prisma.$transaction([
    prisma.importJob.update({
      where: { id: job.id },
      data: { status: "ANALYZING", startedAt: new Date(), errorMessage: null },
    }),
    prisma.sourceDocument.update({
      where: { id: job.sourceDocumentId },
      data: { processingStatus: "PROCESSING" },
    }),
  ]);

  const python = process.env.PDF_WORKER_PYTHON?.trim() || "python";
  const timeoutSeconds = Math.max(5, Number(process.env.PDF_PAGE_TIMEOUT_SECONDS ?? 60));
  const worker = spawn(
    /* turbopackIgnore: true */
    python,
    [
      path.resolve(process.cwd(), "tools/pdf_import/process.py"),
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
    ],
    { cwd: process.cwd(), env: process.env, stdio: ["ignore", log, log], windowsHide: true },
  );

  const maximumMinutes = Math.max(1, Number(process.env.PDF_JOB_TIMEOUT_MINUTES ?? 120));
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    worker.kill();
  }, maximumMinutes * 60_000);
  const exit = new Promise<number>((resolve) => {
    worker.once("error", () => resolve(-1));
    worker.once("exit", (code) => resolve(code ?? -1));
  });
  while (worker.exitCode === null && !worker.killed) {
    await delay(750);
    await synchronizeProgress(job.id, progressPath);
  }
  const exitCode = await exit;
  clearTimeout(timeout);
  log.end();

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
        data: { status: "FAILED", completedAt: new Date(), errorMessage: message },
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
  const names = [
    ...new Set(
      result.candidates
        .map((candidate) => normalizedMonsterName(candidate.parsedData.name))
        .filter(Boolean),
    ),
  ];
  const duplicates = await prisma.monster.findMany({
    where: { normalizedName: { in: names }, ruleset: job.sourceDocument.sourceBook.ruleset },
    select: { id: true, normalizedName: true },
  });
  const duplicateByName = new Map(
    duplicates.map((monster) => [monster.normalizedName, monster.id]),
  );

  await prisma.$transaction(async (transaction) => {
    await transaction.monsterImportCandidate.deleteMany({ where: { importJobId: job.id } });
    for (const candidate of result.candidates) {
      const duplicateMonsterId = duplicateByName.get(
        normalizedMonsterName(candidate.parsedData.name),
      );
      await transaction.monsterImportCandidate.create({
        data: {
          importJobId: job.id,
          sourcePageStart: candidate.sourcePageStart,
          sourcePageEnd: candidate.sourcePageEnd,
          extractionMethod: candidate.extractionMethod,
          rawText: candidate.rawText,
          parsedData: candidate.parsedData as Prisma.InputJsonValue,
          fieldConfidence: candidate.fieldConfidence,
          confidence: candidate.confidence,
          confidenceLevel: candidate.confidenceLevel,
          status:
            candidate.status === "FAILED"
              ? "FAILED"
              : duplicateMonsterId
                ? "NEEDS_REVIEW"
                : candidate.status,
          validationErrors: candidate.validationErrors,
          warnings: candidate.warnings,
          duplicateMonsterId,
        },
      });
    }
    await transaction.importJob.update({
      where: { id: job.id },
      data: {
        status: result.candidates.length ? "REVIEW_REQUIRED" : "COMPLETED",
        ...result.stats,
        completedAt: new Date(),
        extractorVersion: result.extractorVersion,
        parserVersion: result.parserVersion,
        ocrEngine: result.ocrEngine,
        ocrVersion: result.ocrVersion,
        errorMessage: result.pageErrors.length
          ? `${result.pageErrors.length} page(s) could not be processed. Review worker diagnostics.`
          : null,
      },
    });
    await transaction.sourceDocument.update({
      where: { id: job.sourceDocumentId },
      data: { processingStatus: "READY", pageCount: result.stats.totalPages },
    });
  });
}

export function queuePdfImportJob(jobId: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) throw new Error("Invalid import job identifier.");
  const script = path.resolve(process.cwd(), "scripts/process-pdf-job.ts");
  const child = spawn(process.execPath, ["--import", "tsx", script, jobId], {
    cwd: process.cwd(),
    env: process.env,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.once("error", (error) => {
    void prisma.importJob.updateMany({
      where: { id: jobId, status: "QUEUED" },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: `The local PDF runner could not start: ${error.message}`,
      },
    });
  });
  child.unref();
}
