import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { jobStorageDirectory, resolvePrivatePath } from "./storage";
import { documentMarkdownMetadataSchema } from "./markdown-metadata";
export {
  documentMarkdownMetadataSchema,
  isReusableDocumentMarkdown,
  type DocumentMarkdownMetadata,
} from "./markdown-metadata";

export function jobMarkdownSnapshotPath(jobId: string): string {
  jobStorageDirectory(jobId); // Validate the identifier through the private-storage boundary.
  return path.posix.join("imports", jobId, "extracted.md");
}

export async function hasJobMarkdownSnapshot(jobId: string): Promise<boolean> {
  try {
    await access(resolvePrivatePath(jobMarkdownSnapshotPath(jobId)));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** The worker publishes this manifest before detection, so parser errors cannot lose the document. */
export async function readJobMarkdownArtifact(jobId: string) {
  const directory = jobStorageDirectory(jobId);
  let contents: string;
  try {
    contents = await readFile(path.join(directory, "document.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const metadata = documentMarkdownMetadataSchema.parse(JSON.parse(contents));
  const markdownPath = jobMarkdownSnapshotPath(jobId);
  await access(resolvePrivatePath(markdownPath));
  return { markdownPath, metadata };
}

/** Markdown is sufficient on its own; the old result supplies optional matching geometry only. */
export async function markdownReuseArguments(
  markdownPath: string | null,
  retryOfJobId: string | null,
): Promise<string[]> {
  const args: string[] = [];
  if (markdownPath) {
    const absolutePath = resolvePrivatePath(markdownPath);
    try {
      await access(absolutePath);
    } catch {
      throw new Error("The saved Markdown is unavailable. Regenerate the document from its PDF.");
    }
    args.push("--reuse-markdown", absolutePath);
    // Geometry belongs to the extraction that generated this Markdown, not the most recent job.
    const geometryPath = path.join(path.dirname(absolutePath), "result.json");
    try {
      await access(geometryPath);
      args.push("--reuse-result", geometryPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  } else if (retryOfJobId) {
    const legacyResult = path.join(jobStorageDirectory(retryOfJobId), "result.json");
    try {
      await access(legacyResult);
    } catch {
      throw new Error(
        "No reusable extraction is available. Process the source PDF to generate Markdown.",
      );
    }
    args.push("--reuse-result", legacyResult);
  }
  return args;
}
