import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrivateStorageError, resolvePathInsideRoot } from "./private-path";
import { resolveAppPaths } from "../../lib/app-paths";

export { PrivateStorageError } from "./private-path";

export function privateStorageRoot(): string {
  return resolveAppPaths().privateStorage;
}

export function resolvePrivatePath(relativePath: string): string {
  return resolvePathInsideRoot(privateStorageRoot(), relativePath);
}

export async function ensurePrivateStorage(): Promise<void> {
  const paths = resolveAppPaths();
  await Promise.all(
    [paths.documents, paths.documentUploads, paths.imports, paths.pages].map((directory) =>
      mkdir(directory, { recursive: true }),
    ),
  );
}

export function sanitizeOriginalFilename(filename: string): string {
  const base = path.posix
    .basename(filename.replaceAll("\\", "/"))
    .replace(/[\u0000-\u001f\u007f]/g, "");
  const safe = base.replace(/[^\p{L}\p{N}._ ()-]/gu, "_").slice(0, 240);
  return safe || "document.pdf";
}

export function pdfSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function maximumPdfBytes(): number {
  const configured = Number(process.env.MAX_PDF_UPLOAD_MB ?? 500);
  const megabytes = Number.isFinite(configured) && configured > 0 ? configured : 500;
  return Math.floor(megabytes * 1024 * 1024);
}

export function maximumPdfMegabytes(): number {
  return Math.floor(maximumPdfBytes() / 1024 / 1024);
}

export function validatePdfBytes(bytes: Uint8Array, filename: string, mimeType: string): void {
  if (!filename.toLowerCase().endsWith(".pdf")) {
    throw new PrivateStorageError("Only files with a .pdf extension are accepted.");
  }
  if (mimeType && mimeType !== "application/pdf" && mimeType !== "application/octet-stream") {
    throw new PrivateStorageError(`Unsupported MIME type: ${mimeType}. Only PDF is accepted.`);
  }
  if (bytes.byteLength === 0) throw new PrivateStorageError("The uploaded PDF is empty.");
  if (bytes.byteLength > maximumPdfBytes()) {
    throw new PrivateStorageError(
      `The PDF exceeds the configured ${Math.floor(maximumPdfBytes() / 1024 / 1024)} MB limit.`,
    );
  }
  const magic = new TextDecoder("ascii").decode(bytes.slice(0, 5));
  if (magic !== "%PDF-") {
    throw new PrivateStorageError("The file does not have a valid PDF header.");
  }
}

export async function storePdf(bytes: Uint8Array): Promise<{
  storedFilename: string;
  storagePath: string;
  absolutePath: string;
  sha256: string;
}> {
  await ensurePrivateStorage();
  const storedFilename = `${randomUUID()}.pdf`;
  const storagePath = path.posix.join("documents", storedFilename);
  const absolutePath = resolvePrivatePath(storagePath);
  await writeFile(absolutePath, bytes, { flag: "wx" });
  return {
    storedFilename,
    storagePath,
    absolutePath,
    sha256: pdfSha256(bytes),
  };
}

export async function removePrivateFile(relativePath: string): Promise<void> {
  const absolutePath = resolvePrivatePath(relativePath);
  try {
    await unlink(absolutePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export function jobStorageDirectory(jobId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) {
    throw new PrivateStorageError("Invalid import job identifier.");
  }
  return resolvePrivatePath(path.posix.join("imports", jobId));
}

export async function removeJobArtifacts(jobId: string): Promise<void> {
  await rm(jobStorageDirectory(jobId), { recursive: true, force: true });
}
