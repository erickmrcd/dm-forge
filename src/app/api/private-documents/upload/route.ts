import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  createPrivatePdfImport,
  PdfUploadError,
  pdfUploadMetadataSchema,
} from "@/features/pdf-import/upload";
import { maximumPdfMegabytes, sanitizeOriginalFilename } from "@/features/pdf-import/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function decodedHeader(request: Request, name: string): string {
  const value = request.headers.get(name) ?? "";
  try {
    return decodeURIComponent(value);
  } catch {
    throw new PdfUploadError("INVALID_METADATA", 400, "Los metadatos de la subida no son válidos.");
  }
}

function requestedContentTypes(request: Request): string[] {
  const value =
    request.headers.get("x-dmforge-content-types") ??
    request.headers.get("x-dmforge-content-type") ??
    "";
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function logUpload(fields: Record<string, unknown>): void {
  console.info(`[pdf-upload] ${JSON.stringify(fields)}`);
}

function errorDiagnostic(error: unknown): Record<string, unknown> {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  const candidate = cause as (Error & { code?: string }) | undefined;
  return {
    errorName: candidate?.name ?? "UnknownError",
    errorCode: candidate?.code ?? null,
    errorMessage:
      candidate?.message.replace(/postgres(?:ql)?:\/\/[^\s@]+@/gi, "postgresql://[redacted]@") ??
      "Unknown error",
  };
}

export async function POST(request: Request) {
  const uploadId = randomUUID();
  const startedAt = performance.now();
  let filename = "document.pdf";
  const expectedHeader = request.headers.get("content-length");
  const expectedBytes =
    expectedHeader && /^\d+$/.test(expectedHeader) ? Number(expectedHeader) : null;

  try {
    const parsed = pdfUploadMetadataSchema.safeParse({
      filename: decodedHeader(request, "x-dmforge-filename"),
      title: decodedHeader(request, "x-dmforge-title"),
      shortName: decodedHeader(request, "x-dmforge-short-name"),
      publisher: decodedHeader(request, "x-dmforge-publisher"),
      ruleset: request.headers.get("x-dmforge-ruleset"),
      language: request.headers.get("x-dmforge-language"),
      contentTypes: requestedContentTypes(request),
    });
    if (!parsed.success) {
      throw new PdfUploadError(
        "INVALID_METADATA",
        400,
        parsed.error.issues.map((issue) => issue.message).join(" "),
      );
    }
    filename = sanitizeOriginalFilename(parsed.data.filename);
    logUpload({ uploadId, filename, expectedBytes, result: "started" });
    const result = await createPrivatePdfImport(request, parsed.data, uploadId);
    const durationMs = Math.round(performance.now() - startedAt);
    logUpload({
      uploadId,
      filename,
      expectedBytes,
      receivedBytes: result.receivedBytes,
      durationMs,
      result: "stored",
      sourceDocumentId: result.documentId,
      importJobId: result.importJobId,
      importJobIds: result.importJobIds,
      maxRssDeltaBytes: result.maxRssDeltaBytes,
      maxExternalDeltaBytes: result.maxExternalDeltaBytes,
      maxArrayBuffersDeltaBytes: result.maxArrayBuffersDeltaBytes,
    });
    return NextResponse.json(
      {
        uploadId,
        documentId: result.documentId,
        importJobId: result.importJobId,
        importJobIds: result.importJobIds,
        receivedBytes: result.receivedBytes,
        sha256: result.sha256,
        maxRssDeltaBytes: result.maxRssDeltaBytes,
        maxExternalDeltaBytes: result.maxExternalDeltaBytes,
        maxArrayBuffersDeltaBytes: result.maxArrayBuffersDeltaBytes,
        redirectUrl: `/compendium/import/jobs/${result.importJobId}`,
      },
      { status: 201 },
    );
  } catch (error) {
    const uploadError =
      error instanceof PdfUploadError
        ? error
        : new PdfUploadError("STORAGE_FAILURE", 500, "Error al guardar el documento.", undefined, {
            cause: error,
          });
    logUpload({
      uploadId,
      filename,
      expectedBytes,
      receivedBytes:
        typeof uploadError.details?.receivedBytes === "number"
          ? uploadError.details.receivedBytes
          : null,
      durationMs: Math.round(performance.now() - startedAt),
      result: uploadError.code,
      ...errorDiagnostic(uploadError),
    });
    if (uploadError.code === "UPLOAD_CANCELLED") {
      return new Response(null, { status: 499 });
    }
    return NextResponse.json(
      {
        error: {
          code: uploadError.code,
          message: uploadError.message,
          ...uploadError.details,
        },
        maximumUploadMb: maximumPdfMegabytes(),
      },
      { status: uploadError.status },
    );
  }
}
