import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { slugify } from "@/domain/monster";
import { Prisma } from "@/generated/prisma/client";
import { resolveAppPaths } from "@/lib/app-paths";
import { prisma } from "@/lib/prisma";
import { PDF_CONTENT_TYPES, pdfImportJobPlan } from "./content-types";
import { queuePdfImportJob } from "./runner";
import {
  ensurePrivateStorage,
  maximumPdfBytes,
  maximumPdfMegabytes,
  removeJobArtifacts,
  sanitizeOriginalFilename,
} from "./storage";

const PDF_HEADER = Buffer.from("%PDF-", "ascii");
const PDF_EOF = Buffer.from("%%EOF", "ascii");
const PDF_TAIL_BYTES = 64 * 1024;

export const pdfUploadMetadataSchema = z.object({
  filename: z.string().trim().min(1, "Select a PDF to import.").max(512),
  title: z.string().trim().min(1, "Book title is required.").max(200),
  shortName: z.string().trim().max(80).optional().default(""),
  publisher: z.string().trim().max(160).optional().default(""),
  ruleset: z.enum(["DND_5E_2014", "DND_5E_2024", "OTHER"]),
  language: z.enum(["AUTO", "ENGLISH", "SPANISH", "ENGLISH_SPANISH"]),
  contentTypes: z
    .array(z.enum(PDF_CONTENT_TYPES))
    .min(1, "Select at least one content type.")
    .max(PDF_CONTENT_TYPES.length)
    .transform((values) => [...new Set(values)]),
});

export type PdfUploadMetadata = z.infer<typeof pdfUploadMetadataSchema>;
export type { PdfContentType } from "./content-types";
export type PdfUploadErrorCode =
  | "INVALID_METADATA"
  | "INVALID_PDF"
  | "PDF_TOO_LARGE"
  | "DUPLICATE_DOCUMENT"
  | "UPLOAD_CANCELLED"
  | "INSUFFICIENT_STORAGE"
  | "STORAGE_PERMISSION_DENIED"
  | "STORAGE_FAILURE";

export class PdfUploadError extends Error {
  constructor(
    public readonly code: PdfUploadErrorCode,
    public readonly status: number,
    message: string,
    public readonly details?: Record<string, unknown>,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "PdfUploadError";
  }
}

function invalidPdf(message = "El archivo no es un PDF válido."): PdfUploadError {
  return new PdfUploadError("INVALID_PDF", 400, message);
}

function updateTail(tail: Buffer, tailLength: number, chunk: Buffer): number {
  if (chunk.length >= tail.length) {
    chunk.copy(tail, 0, chunk.length - tail.length);
    return tail.length;
  }
  const overflow = Math.max(0, tailLength + chunk.length - tail.length);
  if (overflow > 0) {
    tail.copy(tail, 0, overflow, tailLength);
    tailLength -= overflow;
  }
  chunk.copy(tail, tailLength);
  return tailLength + chunk.length;
}

function clientAborted(error: unknown, signal: AbortSignal): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const name = (error as Error | undefined)?.name;
  return (
    signal.aborted ||
    name === "AbortError" ||
    code === "ABORT_ERR" ||
    code === "ECONNRESET" ||
    code === "ERR_STREAM_PREMATURE_CLOSE"
  );
}

function storageError(error: unknown): PdfUploadError {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOSPC") {
    return new PdfUploadError(
      "INSUFFICIENT_STORAGE",
      500,
      "No hay suficiente espacio en disco para guardar el PDF.",
      undefined,
      { cause: error },
    );
  }
  if (code === "EACCES" || code === "EPERM") {
    return new PdfUploadError(
      "STORAGE_PERMISSION_DENIED",
      500,
      "DM Forge no tiene permiso para guardar el PDF.",
      undefined,
      { cause: error },
    );
  }
  return new PdfUploadError("STORAGE_FAILURE", 500, "Error al guardar el documento.", undefined, {
    cause: error,
  });
}

function expectedContentLength(request: Request): number | undefined {
  const value = request.headers.get("content-length");
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

async function receivePdf(
  request: Request,
  uploadId: string,
  sanitizedFilename: string,
): Promise<{
  temporaryPath: string;
  receivedBytes: number;
  sha256: string;
  maxRssDeltaBytes: number;
  maxExternalDeltaBytes: number;
  maxArrayBuffersDeltaBytes: number;
}> {
  if (!sanitizedFilename.toLowerCase().endsWith(".pdf")) {
    throw invalidPdf("Solo se aceptan archivos con extensión .pdf.");
  }
  const mimeType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mimeType !== "application/pdf" && mimeType !== "application/octet-stream") {
    throw invalidPdf("El tipo de archivo no es un PDF válido.");
  }
  if (!request.body) throw invalidPdf("El PDF está vacío.");

  const limit = maximumPdfBytes();
  const expectedBytes = expectedContentLength(request);
  if (expectedBytes !== undefined && expectedBytes > limit) {
    throw new PdfUploadError(
      "PDF_TOO_LARGE",
      413,
      `El PDF supera el tamaño máximo permitido de ${maximumPdfMegabytes()} MB.`,
      { maximumBytes: limit, receivedBytes: 0, expectedBytes },
    );
  }

  const paths = resolveAppPaths();
  const temporaryPath = path.join(paths.documentUploads, `${uploadId}.part`);
  let receivedBytes = 0;
  let headerBytes = 0;
  const header = Buffer.alloc(PDF_HEADER.length);
  const tail = Buffer.alloc(PDF_TAIL_BYTES);
  let tailLength = 0;
  const hash = createHash("sha256");
  const memoryAtStart = process.memoryUsage();
  let maximumRss = memoryAtStart.rss;
  let maximumExternal = memoryAtStart.external;
  let maximumArrayBuffers = memoryAtStart.arrayBuffers;

  const verifier = new Transform({
    transform(chunk: Buffer | Uint8Array, _encoding, callback) {
      const bytes = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      receivedBytes += bytes.length;
      const memory = process.memoryUsage();
      maximumRss = Math.max(maximumRss, memory.rss);
      maximumExternal = Math.max(maximumExternal, memory.external);
      maximumArrayBuffers = Math.max(maximumArrayBuffers, memory.arrayBuffers);
      if (receivedBytes > limit) {
        callback(
          new PdfUploadError(
            "PDF_TOO_LARGE",
            413,
            `El PDF supera el tamaño máximo permitido de ${maximumPdfMegabytes()} MB.`,
            { maximumBytes: limit, receivedBytes, expectedBytes },
          ),
        );
        return;
      }
      if (headerBytes < header.length) {
        const copied = bytes.copy(header, headerBytes, 0, header.length - headerBytes);
        headerBytes += copied;
        if (headerBytes === header.length && !header.equals(PDF_HEADER)) {
          callback(invalidPdf());
          return;
        }
      }
      hash.update(bytes);
      tailLength = updateTail(tail, tailLength, bytes);
      callback(null, bytes);
    },
  });

  try {
    await ensurePrivateStorage();
    const output = createWriteStream(temporaryPath, { flags: "wx", flush: true });
    await pipeline(Readable.fromWeb(request.body as never), verifier, output, {
      signal: request.signal,
    });
    if (receivedBytes === 0) throw invalidPdf("El PDF está vacío.");
    if (headerBytes < PDF_HEADER.length || !header.equals(PDF_HEADER)) throw invalidPdf();
    if (!tail.subarray(0, tailLength).includes(PDF_EOF)) {
      throw invalidPdf("El PDF está incompleto o malformado.");
    }
    if (expectedBytes !== undefined && receivedBytes !== expectedBytes) {
      throw new PdfUploadError("UPLOAD_CANCELLED", 400, "La subida del PDF quedó incompleta.");
    }
    return {
      temporaryPath,
      receivedBytes,
      sha256: hash.digest("hex"),
      maxRssDeltaBytes: Math.max(0, maximumRss - memoryAtStart.rss),
      maxExternalDeltaBytes: Math.max(0, maximumExternal - memoryAtStart.external),
      maxArrayBuffersDeltaBytes: Math.max(0, maximumArrayBuffers - memoryAtStart.arrayBuffers),
    };
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    if (error instanceof PdfUploadError) throw error;
    if (clientAborted(error, request.signal)) {
      throw new PdfUploadError("UPLOAD_CANCELLED", 400, "Upload cancelado.", undefined, {
        cause: error,
      });
    }
    throw storageError(error);
  }
}

export type CompletedPdfUpload = {
  documentId: string;
  importJobId: string;
  importJobIds: string[];
  storagePath: string;
  sha256: string;
  receivedBytes: number;
  maxRssDeltaBytes: number;
  maxExternalDeltaBytes: number;
  maxArrayBuffersDeltaBytes: number;
};

export async function createPrivatePdfImport(
  request: Request,
  metadata: PdfUploadMetadata,
  uploadId: string,
): Promise<CompletedPdfUpload> {
  const sanitizedFilename = sanitizeOriginalFilename(metadata.filename);
  const received = await receivePdf(request, uploadId, sanitizedFilename);
  if (request.signal.aborted) {
    await rm(received.temporaryPath, { force: true }).catch(() => undefined);
    throw new PdfUploadError("UPLOAD_CANCELLED", 400, "Upload cancelado.");
  }
  const paths = resolveAppPaths();
  const storedFilename = `${randomUUID()}.pdf`;
  const storagePath = path.posix.join("documents", storedFilename);
  const absolutePath = path.join(paths.documents, storedFilename);
  let moved = false;
  try {
    const existing = await prisma.sourceDocument.findUnique({
      where: { sha256: received.sha256 },
      include: {
        sourceBook: true,
        jobs: { orderBy: { createdAt: "desc" } },
      },
    });
    if (existing && !existing.deletedAt) {
      throw new PdfUploadError("DUPLICATE_DOCUMENT", 409, "Este documento ya se ha importado.", {
        documentId: existing.id,
        existingJobId: existing.jobs[0]?.id,
      });
    }
    if (request.signal.aborted) {
      throw new PdfUploadError("UPLOAD_CANCELLED", 400, "Upload cancelado.");
    }
    await rename(received.temporaryPath, absolutePath);
    moved = true;
    if (existing?.deletedAt) {
      await Promise.all(existing.jobs.map((job) => removeJobArtifacts(job.id)));
    }
    const suffix = randomUUID().slice(0, 8);
    const result = await prisma.$transaction(async (transaction) => {
      const bookData = {
        title: metadata.title,
        shortName: metadata.shortName || null,
        publisher: metadata.publisher || null,
        ruleset: metadata.ruleset,
        language: metadata.language,
      } as const;
      const book = existing?.sourceBookId
        ? await transaction.sourceBook.update({
            where: { id: existing.sourceBookId },
            data: bookData,
          })
        : await transaction.sourceBook.create({
            data: {
              ...bookData,
              slug: `${slugify(metadata.title) || "private-book"}-${suffix}`,
              sourceType: "PRIVATE",
            },
          });
      const document = existing
        ? await transaction.sourceDocument.update({
            where: { id: existing.id },
            data: {
              sourceBookId: book.id,
              title: metadata.title,
              originalFilename: sanitizedFilename,
              storedFilename,
              storagePath,
              mimeType: "application/pdf",
              fileSize: BigInt(received.receivedBytes),
              pageCount: null,
              processingStatus: "STORED",
              markdownPath: null,
              markdownMetadata: Prisma.DbNull,
              deletedAt: null,
              jobs: { deleteMany: {} },
            },
          })
        : await transaction.sourceDocument.create({
            data: {
              sourceBookId: book.id,
              title: metadata.title,
              originalFilename: sanitizedFilename,
              storedFilename,
              storagePath,
              sha256: received.sha256,
              mimeType: "application/pdf",
              fileSize: BigInt(received.receivedBytes),
              processingStatus: "STORED",
            },
          });
      const jobs: { id: string }[] = [];
      for (const plan of pdfImportJobPlan(metadata.contentTypes, false)) {
        const reuseSourceJobId: string | undefined = jobs[0]?.id;
        jobs.push(
          await transaction.importJob.create({
            data: {
              sourceDocumentId: document.id,
              ocrLanguage: metadata.language,
              type: plan.type,
              reuseExtraction: plan.reuseExtraction,
              retryOfJobId: reuseSourceJobId,
            },
          }),
        );
      }
      return { document, jobs };
    });
    const firstJob = result.jobs[0];
    if (!firstJob) throw new Error("No import jobs were created.");
    queuePdfImportJob(firstJob.id);
    return {
      documentId: result.document.id,
      importJobId: firstJob.id,
      importJobIds: result.jobs.map((job) => job.id),
      storagePath,
      sha256: received.sha256,
      receivedBytes: received.receivedBytes,
      maxRssDeltaBytes: received.maxRssDeltaBytes,
      maxExternalDeltaBytes: received.maxExternalDeltaBytes,
      maxArrayBuffersDeltaBytes: received.maxArrayBuffersDeltaBytes,
    };
  } catch (error) {
    await rm(received.temporaryPath, { force: true }).catch(() => undefined);
    if (moved) await rm(absolutePath, { force: true }).catch(() => undefined);
    if (error instanceof PdfUploadError) throw error;
    if ((error as { code?: string } | undefined)?.code === "P2002") {
      const duplicate = await prisma.sourceDocument.findUnique({
        where: { sha256: received.sha256 },
        include: { jobs: { orderBy: { createdAt: "desc" }, take: 1 } },
      });
      if (duplicate) {
        throw new PdfUploadError(
          "DUPLICATE_DOCUMENT",
          409,
          "Este documento ya se ha importado.",
          { documentId: duplicate.id, existingJobId: duplicate.jobs[0]?.id },
          { cause: error },
        );
      }
    }
    throw storageError(error);
  }
}
