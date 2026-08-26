import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export class PrivateStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrivateStorageError";
  }
}

export function privateStorageRoot(): string {
  const configured = process.env.PRIVATE_STORAGE_PATH?.trim() || "storage/private";
  return path.resolve(process.cwd(), configured);
}

export function resolvePrivatePath(relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath)) {
    throw new PrivateStorageError("Private storage paths must be non-empty relative paths.");
  }
  const root = privateStorageRoot();
  const resolved = path.resolve(root, relativePath);
  const relation = path.relative(root, resolved);
  if (relation.startsWith("..") || path.isAbsolute(relation)) {
    throw new PrivateStorageError("The requested path is outside private storage.");
  }
  return resolved;
}

export async function ensurePrivateStorage(): Promise<void> {
  await Promise.all(
    ["documents", "imports", "pages"].map((directory) =>
      mkdir(resolvePrivatePath(directory), { recursive: true }),
    ),
  );
}

export function sanitizeOriginalFilename(filename: string): string {
  const base = path.basename(filename).replace(/[\u0000-\u001f\u007f]/g, "");
  const safe = base.replace(/[^a-zA-Z0-9._ ()\-áéíóúüñÁÉÍÓÚÜÑ]/g, "_").slice(0, 240);
  return safe || "document.pdf";
}

export function maximumPdfBytes(): number {
  const configured = Number(process.env.MAX_PDF_UPLOAD_MB ?? 50);
  const megabytes = Number.isFinite(configured) && configured > 0 ? configured : 50;
  return Math.floor(megabytes * 1024 * 1024);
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
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function jobStorageDirectory(jobId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) {
    throw new PrivateStorageError("Invalid import job identifier.");
  }
  return resolvePrivatePath(path.posix.join("imports", jobId));
}
