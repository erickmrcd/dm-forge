import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/lib/prisma";
import { processPdfImportJob } from "../src/features/pdf-import/runner";
import { documentMarkdownMetadataSchema } from "../src/features/pdf-import/markdown-metadata";
import { createPdfImportRetryJob } from "../src/features/pdf-import/job-control";

describe.sequential("PDF to Markdown to persisted monster review", () => {
  let root: string;
  let bookId: string;
  let documentId: string;
  let originalJobId: string;
  let originalMarkdownPath: string;
  let originalMarkdown: string;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "dmforge-document-flow-"));
    vi.stubEnv("PRIVATE_STORAGE_PATH", root);
    await mkdir(path.join(root, "documents"));
    execFileSync(
      process.env.PDF_WORKER_PYTHON || "python",
      [
        "-c",
        [
          "from pathlib import Path",
          "import sys",
          "from tools.pdf_import.tests.fixture_factory import ASH_CAVERN_STALKER, native_text_pdf",
          "native_text_pdf(Path(sys.argv[1]), [ASH_CAVERN_STALKER, ASH_CAVERN_STALKER.replace('ASH CAVERN STALKER', 'MIST CAVERN WATCHER')])",
        ].join("\n"),
        path.join(root, "documents", "synthetic.pdf"),
      ],
      { windowsHide: true },
    );
    const book = await prisma.sourceBook.create({
      data: {
        slug: `markdown-fixture-${suffix}`,
        title: "Fictional Markdown Bestiary",
        sourceType: "PRIVATE",
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
      },
    });
    bookId = book.id;
    const document = await prisma.sourceDocument.create({
      data: {
        sourceBookId: bookId,
        title: book.title,
        originalFilename: "synthetic.pdf",
        storedFilename: "synthetic.pdf",
        storagePath: "documents/synthetic.pdf",
        sha256: `markdown-fixture-${suffix}`,
        mimeType: "application/pdf",
      },
    });
    documentId = document.id;
    expect(document.markdownPath).toBeNull();
    expect(document.markdownMetadata).toBeNull();
  });

  afterAll(async () => {
    if (documentId) await prisma.sourceDocument.deleteMany({ where: { id: documentId } });
    if (bookId) await prisma.sourceBook.deleteMany({ where: { id: bookId } });
    vi.unstubAllEnvs();
    if (root) await rm(root, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it("extracts a legacy-compatible PDF and detects all monsters for human review", async () => {
    const job = await prisma.importJob.create({
      data: {
        sourceDocumentId: documentId,
        ocrLanguage: "ENGLISH",
      },
    });
    originalJobId = job.id;
    await processPdfImportJob(job.id);
    const completed = await prisma.importJob.findUniqueOrThrow({
      where: { id: job.id },
      include: {
        candidates: { orderBy: { sourcePageStart: "asc" } },
        sourceDocument: true,
      },
    });
    expect(completed).toMatchObject({
      status: "REVIEW_REQUIRED",
      nativePages: 2,
      ocrPages: 0,
      detectedCandidates: 2,
    });
    expect(completed.candidates).toHaveLength(2);
    expect(completed.candidates.map((candidate) => candidate.sourcePageStart)).toEqual([1, 2]);
    expect(completed.candidates.every((candidate) => candidate.importedMonsterId === null)).toBe(
      true,
    );
    expect(completed.candidates[0]?.sourceFragments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rawMarkdown: expect.stringContaining("ASH CAVERN STALKER") }),
      ]),
    );
    expect(
      documentMarkdownMetadataSchema.parse(completed.sourceDocument.markdownMetadata),
    ).toMatchObject({ extractionStatus: "EXTRACTED", pageCount: 2, textPages: 2, ocrPages: 0 });
    originalMarkdownPath = completed.sourceDocument.markdownPath!;
    originalMarkdown = await readFile(path.join(root, originalMarkdownPath), "utf8");
    expect(originalMarkdown).toContain("<!-- source-page: 1 -->");
    expect(originalMarkdown).toContain("<!-- source-page: 2 -->");
    expect(originalMarkdown).toContain("ASH CAVERN STALKER");
    expect(originalMarkdown).toContain("MIST CAVERN WATCHER");
    expect(await prisma.monsterSource.count({ where: { sourceDocumentId: documentId } })).toBe(0);
  }, 30_000);

  it("reparses Markdown alone with the PDF and old extraction JSON unavailable", async () => {
    await unlink(path.join(root, "documents", "synthetic.pdf"));
    await unlink(path.join(root, "imports", originalJobId, "result.json"));
    const job = await prisma.importJob.create({
      data: {
        sourceDocumentId: documentId,
        ocrLanguage: "ENGLISH",
        reuseExtraction: true,
        retryOfJobId: originalJobId,
      },
    });
    await processPdfImportJob(job.id);
    const reparsed = await prisma.importJob.findUniqueOrThrow({
      where: { id: job.id },
      include: {
        candidates: { orderBy: { sourcePageStart: "asc" } },
        sourceDocument: true,
      },
    });
    expect(reparsed.status).toBe("REVIEW_REQUIRED");
    expect(reparsed.candidates).toHaveLength(2);
    expect(reparsed.candidates.map((candidate) => candidate.sourcePageStart)).toEqual([1, 2]);
    expect(await readFile(path.join(root, originalMarkdownPath), "utf8")).toBe(originalMarkdown);
    expect(await readFile(path.join(root, reparsed.sourceDocument.markdownPath!), "utf8")).toBe(
      originalMarkdown,
    );
    expect(
      await prisma.monsterImportCandidate.count({ where: { importJobId: originalJobId } }),
    ).toBe(2);
  }, 30_000);

  it("retries parser failures from the reusable Markdown by default", async () => {
    const failed = await prisma.importJob.create({
      data: {
        sourceDocumentId: documentId,
        status: "FAILED",
        errorMessage: "Synthetic parser failure",
      },
    });
    const retry = await createPdfImportRetryJob(failed.id);
    expect(retry).toMatchObject({
      retryOfJobId: failed.id,
      sourceDocumentId: documentId,
      reuseExtraction: true,
    });
  });
});
