import type { ImportJobStatus } from "../../generated/prisma/client";

export const ACTIVE_IMPORT_STATUSES: ImportJobStatus[] = [
  "ANALYZING",
  "EXTRACTING",
  "OCR",
  "DETECTING",
  "PARSING",
  "VALIDATING",
];

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function pdfImportMaxConcurrency(): number {
  return positiveInteger(process.env.PDF_IMPORT_MAX_CONCURRENCY, 1);
}

export function pdfImportStaleMinutes(): number {
  return positiveInteger(process.env.PDF_IMPORT_STALE_MINUTES, 5);
}

export function pdfImportPersistenceTimeoutMs(): number {
  return positiveInteger(process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS, 120) * 1_000;
}
