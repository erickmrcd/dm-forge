import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique, findFirst } = vi.hoisted(() => ({ findUnique: vi.fn(), findFirst: vi.fn() }));
vi.mock("../src/lib/prisma", () => ({
  prisma: { sourceDocument: { findUnique }, importJob: { findFirst } },
}));

import { GET } from "../src/app/api/source-documents/[id]/markdown/route";

const originalPrivateStorage = process.env.PRIVATE_STORAGE_PATH;
const markdown =
  '# Fictional Bestiary\n\n<!-- source-page: 1 -->\n\n## Guardián de cristal\n\n<script>alert("fiction")</script>\n';
let privateStorage = "";

function getMarkdown() {
  return GET(new Request("http://localhost/api/source-documents/fictional/markdown"), {
    params: Promise.resolve({ id: "fictional" }),
  });
}

function getJobMarkdown(jobId: string) {
  return GET(new Request(`http://localhost/api/source-documents/fictional/markdown?job=${jobId}`), {
    params: Promise.resolve({ id: "fictional" }),
  });
}

describe("private Markdown inspection", () => {
  beforeAll(async () => {
    privateStorage = await mkdtemp(path.join(tmpdir(), "dm-forge-markdown-route-"));
    await mkdir(path.join(privateStorage, "imports", "extraction-job"), { recursive: true });
    await writeFile(
      path.join(privateStorage, "imports", "extraction-job", "extracted.md"),
      markdown,
      "utf8",
    );
  });

  beforeEach(() => {
    process.env.PRIVATE_STORAGE_PATH = privateStorage;
    findUnique.mockReset();
    findFirst.mockReset();
    findUnique.mockResolvedValue({
      id: "fictional",
      markdownPath: "imports/extraction-job/extracted.md",
      deletedAt: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalPrivateStorage === undefined) delete process.env.PRIVATE_STORAGE_PATH;
    else process.env.PRIVATE_STORAGE_PATH = originalPrivateStorage;
  });

  afterAll(async () => {
    await rm(privateStorage, { recursive: true, force: true });
  });

  it("returns exact Unicode Markdown and page markers as non-cacheable plain text", async () => {
    const response = await getMarkdown();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(markdown);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe('inline; filename="extracted.md"');
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "fictional" },
      select: { id: true, markdownPath: true, deletedAt: true },
    });
  });

  it.each([
    ["unknown document", null],
    ["legacy document", { id: "fictional", markdownPath: null, deletedAt: null }],
    [
      "deleted document",
      {
        id: "fictional",
        markdownPath: "imports/extraction-job/extracted.md",
        deletedAt: new Date(),
      },
    ],
  ])("does not serve Markdown for an %s", async (_label, document) => {
    findUnique.mockResolvedValue(document);
    const response = await getMarkdown();
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).not.toContain("Fictional Bestiary");
  });

  it("explains how to recover a missing private artifact", async () => {
    findUnique.mockResolvedValue({
      id: "fictional",
      markdownPath: "imports/missing.md",
      deletedAt: null,
    });
    const response = await getMarkdown();
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Regenerate it from the PDF");
  });

  it("keeps a corrupt path inside private storage and hides filesystem details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    findUnique.mockResolvedValue({
      id: "fictional",
      markdownPath: "../outside.md",
      deletedAt: null,
    });
    const response = await getMarkdown();
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe("The private Markdown file could not be read.");
  });

  it("serves an immutable job snapshot instead of the document's latest Markdown", async () => {
    findFirst.mockResolvedValue({ id: "extraction-job" });
    const response = await getJobMarkdown("extraction-job");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(markdown);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: "extraction-job", sourceDocumentId: "fictional" },
      select: { id: true },
    });
  });

  it("does not fall back to another document snapshot for an unknown job", async () => {
    findFirst.mockResolvedValue(null);
    const response = await getJobMarkdown("different-job");
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Fictional Bestiary");
  });
});
