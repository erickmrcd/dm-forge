import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  documentMarkdownMetadataSchema,
  isReusableDocumentMarkdown,
  markdownReuseArguments,
  readJobMarkdownArtifact,
} from "../src/features/pdf-import/markdown-document";

const metadata = {
  markdownFile: "extracted.md",
  extractionVersion: "dm-forge-markdown/1",
  extractionStatus: "PARTIAL",
  pageCount: 3,
  textPages: 1,
  ocrPages: 1,
  failedPages: 1,
  pageErrors: [{ pageNumber: 2, message: "Synthetic page failure" }],
};

describe("private Markdown document artifacts", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "dmforge-markdown-"));
    vi.stubEnv("PRIVATE_STORAGE_PATH", root);
    await mkdir(path.join(root, "imports", "original"), { recursive: true });
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  it("keeps older documents with no manifest compatible", async () => {
    expect(await readJobMarkdownArtifact("original")).toBeNull();
    expect(await markdownReuseArguments(null, null)).toEqual([]);
    expect(documentMarkdownMetadataSchema.safeParse(null).success).toBe(false);
    expect(isReusableDocumentMarkdown(null, null)).toBe(false);
    expect(isReusableDocumentMarkdown("imports/original/extracted.md", null)).toBe(false);
  });

  it("can persist a partial document before any parser result exists", async () => {
    const directory = path.join(root, "imports", "original");
    const markdown = "# Ficción & dragones\n\n<!-- source-page: 1 -->\n\nTexto original.\n";
    await writeFile(path.join(directory, "document.json"), JSON.stringify(metadata));
    await writeFile(path.join(directory, "extracted.md"), markdown);
    expect(await readJobMarkdownArtifact("original")).toEqual({
      markdownPath: "imports/original/extracted.md",
      metadata,
    });
    expect(isReusableDocumentMarkdown("imports/original/extracted.md", metadata)).toBe(true);
    expect(
      isReusableDocumentMarkdown("imports/original/extracted.md", {
        ...metadata,
        extractionStatus: "FAILED",
      }),
    ).toBe(false);
    expect(await readFile(path.join(directory, "extracted.md"), "utf8")).toBe(markdown);
    expect(
      await markdownReuseArguments("imports/original/extracted.md", "latest-failed-job"),
    ).toEqual(["--reuse-markdown", path.join(directory, "extracted.md")]);
  });

  it("uses only the geometry belonging to the saved Markdown and supports legacy extraction", async () => {
    const directory = path.join(root, "imports", "original");
    await writeFile(path.join(directory, "extracted.md"), "# Test");
    await writeFile(path.join(directory, "result.json"), "{}");
    expect(await markdownReuseArguments("imports/original/extracted.md", "unrelated-job")).toEqual([
      "--reuse-markdown",
      path.join(directory, "extracted.md"),
      "--reuse-result",
      path.join(directory, "result.json"),
    ]);
    expect(await markdownReuseArguments(null, "original")).toEqual([
      "--reuse-result",
      path.join(directory, "result.json"),
    ]);
  });

  it("rejects missing artifacts without silently running OCR again", async () => {
    await expect(markdownReuseArguments("imports/original/extracted.md", null)).rejects.toThrow(
      "Regenerate",
    );
    await expect(markdownReuseArguments(null, "original")).rejects.toThrow(
      "No reusable extraction",
    );
  });

  it("rejects paths outside private storage and untrusted manifest filenames", async () => {
    await expect(markdownReuseArguments("../../outside.md", null)).rejects.toThrow();
    await expect(readJobMarkdownArtifact("../outside")).rejects.toThrow();
    await writeFile(
      path.join(root, "imports", "original", "document.json"),
      JSON.stringify({ ...metadata, markdownFile: "../../outside.md" }),
    );
    await expect(readJobMarkdownArtifact("original")).rejects.toThrow();
  });
});
