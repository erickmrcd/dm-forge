import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/generated/prisma/client";

const MIB = 1024 * 1024;
const connectionString =
  process.env.DATABASE_URL ?? "postgresql://dmforge:dmforge@localhost:5432/dmforge?schema=public";
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const documentIds: string[] = [];
const sourceBookIds: string[] = [];
const jobIds: string[] = [];
const storedPaths: string[] = [];
let testRoot = "";
let privateStorage = "";
let server: ChildProcess | undefined;
let serverPort = 0;
let serverOutput = "";
let restorableDocumentId = "";
let restorableJobIds: string[] = [];
let originalNextEnv = "";
let originalTsconfig = "";
const testDistDir = `.next-upload-test-${process.pid}`;

type UploadResponse = {
  documentId: string;
  importJobId: string;
  importJobIds: string[];
  receivedBytes: number;
  sha256: string;
  maxRssDeltaBytes: number;
  maxExternalDeltaBytes: number;
  maxArrayBuffersDeltaBytes: number;
  redirectUrl: string;
};

async function availablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      if (!address || typeof address === "string") {
        listener.close();
        reject(new Error("Could not reserve a test port."));
        return;
      }
      listener.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function waitForHealth(port: number): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (server?.exitCode !== null) {
      throw new Error(`Next.js upload test server exited early.\n${serverOutput}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok && ((await response.json()) as { status?: string }).status === "ok") return;
    } catch {
      // The development server is still starting.
    }
    await delay(250);
  }
  throw new Error(`Next.js upload test server did not become healthy.\n${serverOutput}`);
}

async function startServer(maximumUploadMb: number): Promise<void> {
  serverPort = await availablePort();
  serverOutput = "";
  const nextBin = path.resolve("node_modules", "next", "dist", "bin", "next");
  server = spawn(
    process.execPath,
    [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(serverPort)],
    {
      cwd: process.cwd(),
      windowsHide: true,
      env: {
        ...process.env,
        NODE_ENV: "development",
        MAX_PDF_UPLOAD_MB: String(maximumUploadMb),
        PRIVATE_STORAGE_PATH: privateStorage,
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_DIST_DIR: testDistDir,
        PDF_IMPORT_AUTO_START: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  server.stdout?.on("data", (chunk: Buffer) => {
    serverOutput += chunk.toString("utf8");
  });
  server.stderr?.on("data", (chunk: Buffer) => {
    serverOutput += chunk.toString("utf8");
  });
  await waitForHealth(serverPort);
}

async function stopServer(): Promise<void> {
  const active = server;
  server = undefined;
  if (!active || active.exitCode !== null) return;
  active.kill();
  await Promise.race([
    new Promise<void>((resolve) => active.once("exit", () => resolve())),
    delay(10_000).then(() => {
      if (active.exitCode === null) active.kill("SIGKILL");
    }),
  ]);
}

function pdfObject(id: number, value: string): Buffer {
  return Buffer.from(`${id} 0 obj\n${value}\nendobj\n`, "ascii");
}

async function generateSyntheticPdf(
  filename: string,
  minimumBytes: number,
  label: string,
): Promise<{ size: number; sha256: string }> {
  const file = await open(filename, "wx");
  const hash = createHash("sha256");
  const offsets: number[] = [];
  let position = 0;
  const write = async (bytes: Buffer) => {
    await file.write(bytes);
    hash.update(bytes);
    position += bytes.length;
  };
  try {
    await write(Buffer.from("%PDF-1.7\n% DM Forge original synthetic fixture\n", "ascii"));
    offsets[1] = position;
    await write(pdfObject(1, "<</Type/Catalog/Pages 2 0 R>>"));
    offsets[2] = position;
    await write(pdfObject(2, "<</Type/Pages/Count 1/Kids[3 0 R]>>"));
    offsets[3] = position;
    await write(
      pdfObject(
        3,
        "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
      ),
    );
    const safeLabel = label.replace(/[()\\]/g, " ");
    const content = Buffer.from(`BT /F1 12 Tf 72 720 Td (FICTIONAL ${safeLabel}) Tj ET`, "ascii");
    offsets[4] = position;
    await write(
      Buffer.concat([
        Buffer.from(`4 0 obj\n<</Length ${content.length}>>\nstream\n`, "ascii"),
        content,
        Buffer.from("\nendstream\nendobj\n", "ascii"),
      ]),
    );
    offsets[5] = position;
    await write(pdfObject(5, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"));

    const padding = Buffer.from(
      "% DM Forge synthetic padding; original fictional content only.\n".repeat(1024),
      "ascii",
    );
    while (position < minimumBytes) {
      const remaining = minimumBytes - position;
      await write(
        remaining >= padding.length ? padding : Buffer.from(padding.subarray(0, remaining)),
      );
    }

    const xrefOffset = position;
    const entries = offsets
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
      .join("");
    await write(
      Buffer.from(
        `xref\n0 6\n0000000000 65535 f \n${entries}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xrefOffset}\n%%EOF\n`,
        "ascii",
      ),
    );
    await file.sync();
    return { size: position, sha256: hash.digest("hex") };
  } finally {
    await file.close();
  }
}

function uploadHeaders(
  filename: string,
  title: string,
  contentTypes = ["MONSTERS"],
): Record<string, string> {
  return {
    "Content-Type": "application/pdf",
    "X-DMForge-Filename": encodeURIComponent(filename),
    "X-DMForge-Title": encodeURIComponent(title),
    "X-DMForge-Short-Name": "",
    "X-DMForge-Publisher": encodeURIComponent("DM Forge fixtures"),
    "X-DMForge-Ruleset": "DND_5E_2014",
    "X-DMForge-Language": "ENGLISH",
    "X-DMForge-Content-Types": contentTypes.join(","),
  };
}

async function uploadFile(
  filename: string,
  originalFilename: string,
  title: string,
  includeLength = true,
  contentTypes = ["MONSTERS"],
): Promise<Response> {
  const information = await stat(filename);
  const headers = uploadHeaders(originalFilename, title, contentTypes);
  if (includeLength) headers["Content-Length"] = String(information.size);
  return fetch(`http://127.0.0.1:${serverPort}/api/private-documents/upload`, {
    method: "POST",
    headers,
    body: createReadStream(filename) as never,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}

async function remember(response: UploadResponse): Promise<void> {
  documentIds.push(response.documentId);
  jobIds.push(...response.importJobIds);
  const document = await prisma.sourceDocument.findUniqueOrThrow({
    where: { id: response.documentId },
  });
  if (document.sourceBookId) sourceBookIds.push(document.sourceBookId);
  storedPaths.push(path.join(privateStorage, ...document.storagePath.split("/")));
}

async function waitForNoParts(): Promise<void> {
  const temporaryDirectory = path.join(privateStorage, "documents", "tmp");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const entries = await readdir(temporaryDirectory).catch(() => [] as string[]);
    if (!entries.some((entry) => entry.endsWith(".part"))) return;
    await delay(100);
  }
  throw new Error("A partial upload was not cleaned up.");
}

async function abortUpload(title: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const request = http.request({
      hostname: "127.0.0.1",
      port: serverPort,
      path: "/api/private-documents/upload",
      method: "POST",
      headers: {
        ...uploadHeaders("cancelled-large.pdf", title),
        "Content-Length": String(20 * MIB),
      },
    });
    request.on("error", () => resolve());
    request.on("response", (response) => {
      response.resume();
      response.once("end", resolve);
    });
    request.write(Buffer.from("%PDF-1.7\n", "ascii"));
    let written = 0;
    const chunk = Buffer.alloc(64 * 1024, 0x20);
    const timer = setInterval(() => {
      written += chunk.length;
      request.write(chunk);
      if (written >= 2 * MIB) {
        clearInterval(timer);
        request.destroy();
        resolve();
      }
    }, 5);
  });
}

describe.sequential("streaming private PDF upload HTTP endpoint", () => {
  beforeAll(async () => {
    [originalNextEnv, originalTsconfig] = await Promise.all([
      readFile(path.resolve("next-env.d.ts"), "utf8"),
      readFile(path.resolve("tsconfig.json"), "utf8"),
    ]);
    testRoot = await mkdtemp(path.join(tmpdir(), "dm-forge-upload-http-"));
    privateStorage = path.join(testRoot, "private-storage");
    await prisma.$connect();
    await startServer(300);
  }, 120_000);

  afterAll(async () => {
    await stopServer();
    await Promise.all([
      writeFile(path.resolve("next-env.d.ts"), originalNextEnv, "utf8"),
      writeFile(path.resolve("tsconfig.json"), originalTsconfig, "utf8"),
    ]);
    await prisma.sourceDocument.deleteMany({ where: { id: { in: documentIds } } });
    await prisma.sourceBook.deleteMany({ where: { id: { in: sourceBookIds } } });
    await Promise.all(storedPaths.map((storedPath) => rm(storedPath, { force: true })));
    await prisma.$disconnect();
    if (testRoot) await rm(testRoot, { recursive: true, force: true });
    await rm(path.resolve(testDistDir), { recursive: true, force: true });
  }, 60_000);

  it("uploads a small PDF and creates SourceDocument and ImportJob after storage", async () => {
    const title = `Small streaming fixture ${suffix}`;
    const fixture = path.join(testRoot, "small.pdf");
    const generated = await generateSyntheticPdf(fixture, 8 * 1024, title);
    const response = await uploadFile(fixture, "Manual con espacios.pdf", title, true, [
      "MONSTERS",
      "SPELLS",
      "FEATS",
    ]);
    expect(response.status).toBe(201);
    const payload = (await response.json()) as UploadResponse;
    await remember(payload);
    restorableDocumentId = payload.documentId;
    restorableJobIds = payload.importJobIds;
    expect(payload).toMatchObject({ receivedBytes: generated.size, sha256: generated.sha256 });
    const document = await prisma.sourceDocument.findUniqueOrThrow({
      where: { id: payload.documentId },
      include: { jobs: true },
    });
    expect(document).toMatchObject({
      originalFilename: "Manual con espacios.pdf",
      processingStatus: "STORED",
      sha256: generated.sha256,
      fileSize: BigInt(generated.size),
    });
    expect(payload.importJobIds).toHaveLength(3);
    expect(document.jobs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "MONSTER_PDF", reuseExtraction: false }),
        expect.objectContaining({ type: "SPELL_PDF", reuseExtraction: true }),
        expect.objectContaining({ type: "FEAT_PDF", reuseExtraction: true }),
      ]),
    );
    expect(document.jobs.find((job) => job.id === payload.importJobId)?.retryOfJobId).toBeNull();
    expect(
      document.jobs
        .filter((job) => job.id !== payload.importJobId)
        .every((job) => job.retryOfJobId === payload.importJobId),
    ).toBe(true);
    expect((await stat(storedPaths.at(-1)!)).size).toBe(generated.size);
  }, 30_000);

  it("restores a deleted document and replaces its old import history on re-upload", async () => {
    await prisma.importJob.updateMany({
      where: { id: { in: restorableJobIds }, status: "QUEUED" },
      data: { status: "CANCELLED", completedAt: new Date() },
    });
    const previous = await prisma.sourceDocument.findUniqueOrThrow({
      where: { id: restorableDocumentId },
    });
    await rm(path.join(privateStorage, ...previous.storagePath.split("/")), { force: true });
    await prisma.sourceDocument.update({
      where: { id: restorableDocumentId },
      data: {
        processingStatus: "DELETED",
        deletedAt: new Date(),
        markdownPath: null,
      },
    });

    const fixture = path.join(testRoot, "small.pdf");
    const response = await uploadFile(
      fixture,
      "Manual restaurado.pdf",
      `Restored streaming fixture ${suffix}`,
      true,
      ["CHARACTER_CLASSES", "FEATS"],
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as UploadResponse;
    await remember(payload);
    expect(payload.documentId).toBe(restorableDocumentId);
    expect(payload.importJobIds).toHaveLength(2);
    expect(await prisma.importJob.count({ where: { id: { in: restorableJobIds } } })).toBe(0);
    const restored = await prisma.sourceDocument.findUniqueOrThrow({
      where: { id: restorableDocumentId },
      include: { jobs: true },
    });
    expect(restored).toMatchObject({
      deletedAt: null,
      originalFilename: "Manual restaurado.pdf",
      processingStatus: "STORED",
    });
    expect(restored.jobs).toHaveLength(2);
    expect((await stat(storedPaths.at(-1)!)).size).toBeGreaterThan(0);
  }, 60_000);

  it("streams a synthetic PDF larger than 100 MiB without retaining the payload in memory", async () => {
    const title = `Large streaming fixture ${suffix}`;
    const fixture = path.join(testRoot, "large-256mib.pdf");
    const generated = await generateSyntheticPdf(fixture, 256 * MIB, title);
    expect(generated.size).toBeGreaterThanOrEqual(256 * MIB);
    const response = await uploadFile(fixture, "áéíóú ñ.pdf", title);
    expect(response.status).toBe(201);
    const payload = (await response.json()) as UploadResponse;
    await remember(payload);
    expect(payload.receivedBytes).toBe(generated.size);
    expect(payload.sha256).toBe(generated.sha256);
    expect(payload.maxRssDeltaBytes).toBeLessThan(128 * MIB);
    expect(payload.maxExternalDeltaBytes).toBeLessThan(128 * MIB);
    expect(payload.maxArrayBuffersDeltaBytes).toBeLessThan(128 * MIB);
    console.info(
      `[large-upload-memory] bytes=${payload.receivedBytes} rssDelta=${payload.maxRssDeltaBytes} externalDelta=${payload.maxExternalDeltaBytes} arrayBuffersDelta=${payload.maxArrayBuffersDeltaBytes}`,
    );
    const document = await prisma.sourceDocument.findUniqueOrThrow({
      where: { id: payload.documentId },
      include: { jobs: true },
    });
    expect(document.fileSize).toBe(BigInt(generated.size));
    expect(document.sha256).toBe(generated.sha256);
    expect(document.jobs).toHaveLength(1);
    expect((await stat(storedPaths.at(-1)!)).size).toBe(generated.size);
  }, 180_000);

  it("returns 409 for the same SHA-256 without duplicating document or job", async () => {
    const fixture = path.join(testRoot, "large-256mib.pdf");
    const beforeDocuments = await prisma.sourceDocument.count();
    const beforeJobs = await prisma.importJob.count();
    const response = await uploadFile(fixture, "same-content.pdf", `Duplicate ${suffix}`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "DUPLICATE_DOCUMENT", message: "Este documento ya se ha importado." },
    });
    expect(await prisma.sourceDocument.count()).toBe(beforeDocuments);
    expect(await prisma.importJob.count()).toBe(beforeJobs);
    await waitForNoParts();
  }, 180_000);

  it("rejects malformed PDF bytes and leaves no database row or partial file", async () => {
    const title = `Invalid PDF ${suffix}`;
    const response = await fetch(`http://127.0.0.1:${serverPort}/api/private-documents/upload`, {
      method: "POST",
      headers: uploadHeaders("arbitrary.pdf", title),
      body: Buffer.from("not a PDF despite its MIME type", "utf8"),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "INVALID_PDF" } });
    expect(await prisma.sourceBook.count({ where: { title } })).toBe(0);
    await waitForNoParts();
  });

  it.each([
    ["../../evil.pdf", "evil.pdf"],
    ["C:\\Windows\\evil.pdf", "evil.pdf"],
  ])(
    "sanitizes %s without using it as a filesystem path",
    async (original, sanitized) => {
      const title = `Filename fixture ${original} ${suffix}`;
      const fixture = path.join(testRoot, `filename-${sourceBookIds.length}.pdf`);
      await generateSyntheticPdf(fixture, 4 * 1024, title);
      const response = await uploadFile(fixture, original, title);
      expect(response.status).toBe(201);
      const payload = (await response.json()) as UploadResponse;
      await remember(payload);
      const document = await prisma.sourceDocument.findUniqueOrThrow({
        where: { id: payload.documentId },
      });
      expect(document.originalFilename).toBe(sanitized);
      expect(document.storagePath).toMatch(/^documents\/[0-9a-f-]+\.pdf$/);
    },
    30_000,
  );

  it("cleans an aborted upload and keeps the health endpoint available", async () => {
    const title = `Aborted upload ${suffix}`;
    await abortUpload(title);
    await waitForNoParts();
    expect(await prisma.sourceBook.count({ where: { title } })).toBe(0);
    const health = await fetch(`http://127.0.0.1:${serverPort}/api/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok" });
  }, 30_000);

  it("enforces a small configured limit while streaming and returns structured 413", async () => {
    await stopServer();
    await startServer(1);
    const title = `Oversized PDF ${suffix}`;
    const fixture = path.join(testRoot, "oversized-2mib.pdf");
    await generateSyntheticPdf(fixture, 2 * MIB, title);
    const response = await uploadFile(fixture, "oversized.pdf", title, false);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: {
        code: "PDF_TOO_LARGE",
        message: "El PDF supera el tamaño máximo permitido de 1 MB.",
      },
      maximumUploadMb: 1,
    });
    expect(await prisma.sourceBook.count({ where: { title } })).toBe(0);
    await waitForNoParts();
    const health = await fetch(`http://127.0.0.1:${serverPort}/api/health`);
    expect(health.status).toBe(200);
  }, 120_000);
});
