import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSearch, RefreshCw, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import { deleteSourceDocumentAction, reprocessDocumentAction } from "../../actions";
import { JobPoller } from "../../job-poller";

const activeStatuses = new Set([
  "QUEUED",
  "ANALYZING",
  "EXTRACTING",
  "OCR",
  "DETECTING",
  "PARSING",
  "VALIDATING",
]);

function label(value: string) {
  return value.replaceAll("_", " ").toLowerCase();
}

export default async function ImportJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  const job = await prisma.importJob.findUnique({
    where: { id },
    include: {
      sourceDocument: { include: { sourceBook: true } },
      candidates: {
        select: { status: true, confidenceLevel: true, duplicateMonsterId: true },
      },
    },
  });
  if (!job) notFound();
  const high = job.candidates.filter((item) => item.confidenceLevel === "HIGH").length;
  const lowOrReview = job.candidates.filter(
    (item) => item.status === "NEEDS_REVIEW" || item.confidenceLevel === "LOW",
  ).length;
  const rejected = job.candidates.filter((item) => item.status === "REJECTED").length;
  const duplicates = job.candidates.filter((item) => item.duplicateMonsterId).length;
  const active = activeStatuses.has(job.status);
  const bookTitle = job.sourceDocument.sourceBook?.title ?? job.sourceDocument.title;
  return (
    <>
      <JobPoller active={active} />
      <PageHeader
        eyebrow="Compendium · Import job"
        title={bookTitle}
        description={`${label(job.status)} · ${job.sourceDocument.originalFilename}`}
        actions={
          <>
            {!job.sourceDocument.deletedAt ? (
              <Link
                className="button"
                href={`/api/source-documents/${job.sourceDocument.id}`}
                target="_blank"
              >
                <FileSearch size={14} /> Open PDF
              </Link>
            ) : null}
            {!active && !job.sourceDocument.deletedAt ? (
              <form action={reprocessDocumentAction.bind(null, job.sourceDocument.id)}>
                <button className="button" type="submit">
                  <RefreshCw size={14} /> Reprocess
                </button>
              </form>
            ) : null}
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      {job.errorMessage ? <p className="form-error">{job.errorMessage}</p> : null}
      <div className="stat-grid import-stats">
        <div className="stat">
          <strong className="stat-value">
            {job.processedPages} / {job.totalPages || "?"}
          </strong>
          <span className="stat-label">Pages</span>
        </div>
        <div className="stat">
          <strong className="stat-value">{job.nativePages}</strong>
          <span className="stat-label">Native text</span>
        </div>
        <div className="stat">
          <strong className="stat-value">{job.ocrPages}</strong>
          <span className="stat-label">OCR</span>
        </div>
        <div className="stat">
          <strong className="stat-value">{job.detectedCandidates}</strong>
          <span className="stat-label">Detected</span>
        </div>
        <div className="stat">
          <strong className="stat-value">{job.importedCandidates}</strong>
          <span className="stat-label">Imported</span>
        </div>
      </div>
      <section className="section card">
        <div className="section-heading">
          <h2 className="section-title">Analysis summary</h2>
          <span className="badge">{label(job.status)}</span>
        </div>
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>High confidence</dt>
            <dd>{high}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Needs review</dt>
            <dd>{lowOrReview}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Possible duplicates</dt>
            <dd>{duplicates}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Rejected / skipped</dt>
            <dd>{rejected}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Failed pages</dt>
            <dd>{job.failedPages}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Ruleset</dt>
            <dd>{label(job.sourceDocument.sourceBook?.ruleset ?? "OTHER")}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>OCR language</dt>
            <dd>{label(job.ocrLanguage)}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Versions</dt>
            <dd>
              Extractor {job.extractorVersion ?? "—"} · Parser {job.parserVersion ?? "—"} ·{" "}
              {job.ocrEngine ?? "OCR not used"} {job.ocrVersion ?? ""}
            </dd>
          </div>
        </dl>
        {job.candidates.length ? (
          <div className="form-actions">
            <Link
              className="button button-primary"
              href={`/compendium/import/jobs/${job.id}/review`}
            >
              Review candidates
            </Link>
            <Link className="button" href="/compendium/monsters">
              Open Compendium
            </Link>
          </div>
        ) : active ? (
          <p className="muted small">
            This page refreshes automatically while the local worker is running.
          </p>
        ) : (
          <p className="muted small">No monster candidates were detected.</p>
        )}
      </section>
      {!active && !job.sourceDocument.deletedAt ? (
        <section className="section danger-zone">
          <h2 className="section-title">Private document</h2>
          <p className="muted small">
            Deleting the PDF removes the source-page reference. Imported monsters remain in the
            Compendium.
          </p>
          <form action={deleteSourceDocumentAction.bind(null, job.sourceDocument.id)}>
            <button className="button button-danger" type="submit">
              <Trash2 size={14} /> Delete private PDF
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
