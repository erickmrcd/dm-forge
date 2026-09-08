import { readFile } from "node:fs/promises";
import { prisma } from "../../../../../lib/prisma";
import { resolvePrivatePath } from "../../../../../features/pdf-import/storage";
import { jobMarkdownSnapshotPath } from "../../../../../features/pdf-import/markdown-document";

export const dynamic = "force-dynamic";

const privateHeaders = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const document = await prisma.sourceDocument.findUnique({
    where: { id },
    select: { id: true, markdownPath: true, deletedAt: true },
  });
  if (!document || document.deletedAt) {
    return new Response("Processed Markdown is unavailable for this document.", {
      status: 404,
      headers: privateHeaders,
    });
  }

  const requestedJobId = new URL(request.url).searchParams.get("job");
  let markdownPath = document.markdownPath;
  if (requestedJobId) {
    const job = await prisma.importJob.findFirst({
      where: { id: requestedJobId, sourceDocumentId: document.id },
      select: { id: true },
    });
    if (!job) {
      return new Response("Processed Markdown is unavailable for this import job.", {
        status: 404,
        headers: privateHeaders,
      });
    }
    try {
      markdownPath = jobMarkdownSnapshotPath(job.id);
    } catch {
      return new Response("Processed Markdown is unavailable for this import job.", {
        status: 404,
        headers: privateHeaders,
      });
    }
  }
  if (!markdownPath) {
    return new Response("Processed Markdown is unavailable for this document.", {
      status: 404,
      headers: privateHeaders,
    });
  }

  try {
    const markdown = await readFile(resolvePrivatePath(markdownPath), "utf8");
    return new Response(markdown, {
      headers: {
        ...privateHeaders,
        "Content-Disposition": 'inline; filename="extracted.md"',
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return new Response("The private Markdown file is unavailable. Regenerate it from the PDF.", {
        status: 404,
        headers: privateHeaders,
      });
    }
    console.error(`sourceDocument=${id} stage=serve-markdown error`, error);
    return new Response("The private Markdown file could not be read.", {
      status: 500,
      headers: privateHeaders,
    });
  }
}
