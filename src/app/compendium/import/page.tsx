import Link from "next/link";
import { FileClock, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { reconcileStalePdfImportJobs } from "@/features/pdf-import/job-control";
import { maximumPdfMegabytes } from "@/features/pdf-import/storage";
import { documentMarkdownMetadataSchema } from "@/features/pdf-import/markdown-document";
import { prisma } from "@/lib/prisma";
import { purgeSourceDocumentAction } from "./actions";
import { UploadForm } from "./upload-form";

export const metadata = { title: "Import private content" };

function statusLabel(value: string) {
  return value.replaceAll("_", " ").toLowerCase();
}

export default async function PdfImportPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { error, notice } = await searchParams;
  await reconcileStalePdfImportJobs();
  const recentJobs = await prisma.importJob.findMany({
    include: {
      sourceDocument: {
        include: { sourceBook: true, _count: { select: { jobs: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  const seenDocuments = new Set<string>();
  const jobs = recentJobs
    .filter((job) => {
      if (seenDocuments.has(job.sourceDocumentId)) return false;
      seenDocuments.add(job.sourceDocumentId);
      return true;
    })
    .slice(0, 12);
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Import"
        title="Import private content"
        description="Process a private PDF into reusable Markdown, detect content, and review candidates before importing them into the Compendium."
      />
      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <p className="form-notice">{notice}</p> : null}
      <aside className="legal-note">
        DM Forge processes files provided by you. You are responsible for ensuring that you have the
        right to use the documents you import. Private documents and extracted content remain local
        to this installation.
      </aside>
      <UploadForm maximumUploadMb={maximumPdfMegabytes()} />
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Recent import jobs</h2>
        </div>
        {jobs.length ? (
          <div className="list">
            {jobs.map((job) => {
              const markdown = documentMarkdownMetadataSchema.safeParse(
                job.sourceDocument.markdownMetadata,
              );
              const markdownStatus = job.sourceDocument.deletedAt
                ? "deleted"
                : !job.sourceDocument.markdownPath
                  ? "not generated"
                  : markdown.success && markdown.data.extractionStatus === "PARTIAL"
                    ? "partial"
                    : markdown.success && markdown.data.extractionStatus === "FAILED"
                      ? "extraction failed"
                      : "generated";
              return (
                <div className="list-item job-list-item" key={job.id}>
                  <Link className="job-list-link" href={`/compendium/import/jobs/${job.id}`}>
                    <span>
                      <strong>
                        {job.sourceDocument.sourceBook?.title ?? job.sourceDocument.title}
                      </strong>
                      <span className="muted small block-text">
                        {job.type.replace("_PDF", "").replaceAll("_", " ").toLowerCase()} ·{" "}
                        {job.processedPages} / {job.totalPages || "?"} pages ·{" "}
                        {job.detectedCandidates} candidates
                        {job.sourceDocument._count.jobs > 1
                          ? ` · ${job.sourceDocument._count.jobs} analyses`
                          : ""}
                      </span>
                      <span className="muted small block-text">
                        PDF: {job.sourceDocument.deletedAt ? "deleted" : "available"} · Markdown:{" "}
                        {markdownStatus}
                      </span>
                    </span>
                    <span className="badge">
                      <FileClock size={12} /> {statusLabel(job.status)}
                    </span>
                  </Link>
                  <form action={purgeSourceDocumentAction.bind(null, job.sourceDocument.id)}>
                    <button
                      className="button button-danger button-quiet"
                      title="Remove the document and all of its import history"
                      type="submit"
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </form>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="empty">No private documents have been analyzed yet.</p>
        )}
      </section>
    </>
  );
}
