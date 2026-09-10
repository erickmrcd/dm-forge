import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSearch, FileText, RefreshCw, RotateCcw, Square, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import { reconcileStalePdfImportJobs } from "@/features/pdf-import/job-control";
import { documentMarkdownMetadataSchema } from "@/features/pdf-import/markdown-document";
import { hasJobMarkdownSnapshot } from "@/features/pdf-import/markdown-document";
import {
  PDF_CONTENT_TYPES,
  PDF_CONTENT_TYPE_LABELS,
  pdfContentTypeForJob,
} from "@/features/pdf-import/content-types";
import {
  cancelImportJobAction,
  deleteSourceDocumentAction,
  purgeSourceDocumentAction,
  reprocessDocumentAction,
  retryImportJobAction,
} from "../../actions";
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

function countIssues(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function elapsed(startedAt: Date | null, completedAt: Date | null): string {
  if (!startedAt) return "—";
  const seconds = Math.max(
    0,
    Math.floor(((completedAt ?? new Date()).getTime() - startedAt.getTime()) / 1000),
  );
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

export default async function ImportJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  await reconcileStalePdfImportJobs();
  const job = await prisma.importJob.findUnique({
    where: { id },
    include: {
      sourceDocument: {
        include: {
          sourceBook: true,
          jobs: {
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, type: true, status: true, detectedCandidates: true },
          },
        },
      },
      candidates: {
        select: {
          status: true,
          confidenceLevel: true,
          duplicateMonsterId: true,
          warnings: true,
        },
      },
      spellCandidates: {
        select: { status: true, confidenceLevel: true, duplicateSpellId: true, warnings: true },
      },
      magicItemCandidates: {
        select: { status: true, confidenceLevel: true, duplicateMagicItemId: true, warnings: true },
      },
      classCandidates: {
        select: {
          status: true,
          confidenceLevel: true,
          duplicateClassId: true,
          duplicateSubclassId: true,
          warnings: true,
        },
      },
      featCandidates: {
        select: { status: true, confidenceLevel: true, duplicateFeatId: true, warnings: true },
      },
      speciesCandidates: {
        select: {
          status: true,
          confidenceLevel: true,
          duplicateSpeciesId: true,
          duplicateVariantId: true,
          warnings: true,
        },
      },
      backgroundCandidates: {
        select: {
          status: true,
          confidenceLevel: true,
          duplicateBackgroundId: true,
          warnings: true,
        },
      },
    },
  });
  if (!job) notFound();
  const candidates =
    job.type === "SPELL_PDF"
      ? job.spellCandidates
      : job.type === "MAGIC_ITEM_PDF"
        ? job.magicItemCandidates
        : job.type === "CHARACTER_CLASS_PDF"
          ? job.classCandidates
          : job.type === "FEAT_PDF"
            ? job.featCandidates
            : job.type === "SPECIES_PDF"
              ? job.speciesCandidates
              : job.type === "BACKGROUND_PDF"
                ? job.backgroundCandidates
                : job.candidates;
  const high = candidates.filter((item) => item.confidenceLevel === "HIGH").length;
  const lowOrReview = candidates.filter(
    (item) => item.status === "NEEDS_REVIEW" || item.confidenceLevel === "LOW",
  ).length;
  const rejected = candidates.filter((item) => item.status === "REJECTED").length;
  const duplicates = candidates.filter((item) =>
    "duplicateMonsterId" in item
      ? item.duplicateMonsterId
      : "duplicateSpellId" in item
        ? item.duplicateSpellId
        : "duplicateMagicItemId" in item
          ? item.duplicateMagicItemId
          : "duplicateClassId" in item
            ? item.duplicateClassId || item.duplicateSubclassId
            : "duplicateFeatId" in item
              ? item.duplicateFeatId
              : "duplicateSpeciesId" in item
                ? item.duplicateSpeciesId || item.duplicateVariantId
                : item.duplicateBackgroundId,
  ).length;
  const warnings = candidates.reduce((total, item) => total + countIssues(item.warnings), 0);
  const active = activeStatuses.has(job.status);
  const documentActive = job.sourceDocument.jobs.some((related) =>
    activeStatuses.has(related.status),
  );
  const retryable = ["INTERRUPTED", "FAILED", "CANCELLED"].includes(job.status);
  const reusableExtraction = Array.isArray(job.pageMetadata) && job.pageMetadata.length > 0;
  const hasMarkdown = Boolean(job.sourceDocument.markdownPath) && !job.sourceDocument.deletedAt;
  const hasJobMarkdown = !job.sourceDocument.deletedAt && (await hasJobMarkdownSnapshot(job.id));
  const parsedMarkdownMetadata = documentMarkdownMetadataSchema.safeParse(
    job.sourceDocument.markdownMetadata,
  );
  const markdownMetadata = parsedMarkdownMetadata.success ? parsedMarkdownMetadata.data : null;
  const reusableMarkdown = hasMarkdown && markdownMetadata?.extractionStatus !== "FAILED";
  const bookTitle = job.sourceDocument.sourceBook?.title ?? job.sourceDocument.title;
  return (
    <>
      <JobPoller active={documentActive} />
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
            {hasJobMarkdown || hasMarkdown ? (
              <Link
                className="button"
                href={
                  hasJobMarkdown
                    ? `/api/source-documents/${job.sourceDocument.id}/markdown?job=${job.id}`
                    : `/api/source-documents/${job.sourceDocument.id}/markdown`
                }
                target="_blank"
              >
                <FileText size={14} />{" "}
                {hasJobMarkdown ? "View job Markdown" : "View current Markdown"}
              </Link>
            ) : null}
            {!documentActive && !job.sourceDocument.deletedAt ? (
              <details className="content-type-picker">
                <summary className="button">
                  <RefreshCw size={14} /> Analyze content
                </summary>
                <form
                  action={reprocessDocumentAction.bind(null, job.sourceDocument.id)}
                  className="content-type-menu card"
                >
                  <fieldset className="field">
                    <legend>Content types</legend>
                    <div className="content-type-grid">
                      {PDF_CONTENT_TYPES.map((contentType) => (
                        <label className="content-type-option" key={contentType}>
                          <input
                            defaultChecked={contentType === pdfContentTypeForJob(job.type)}
                            name="contentTypes"
                            type="checkbox"
                            value={contentType}
                          />
                          {PDF_CONTENT_TYPE_LABELS[contentType]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="form-actions">
                    <button className="button" name="mode" type="submit" value="FULL">
                      <RefreshCw size={14} />{" "}
                      {hasMarkdown ? "Regenerate and detect" : "Extract and detect"}
                    </button>
                    {reusableMarkdown || (!hasMarkdown && reusableExtraction) ? (
                      <button
                        className="button button-primary"
                        name="mode"
                        type="submit"
                        value="REUSE_EXTRACTION"
                      >
                        <RotateCcw size={14} />{" "}
                        {reusableMarkdown ? "Detect from Markdown" : "Reuse extraction"}
                      </button>
                    ) : null}
                  </div>
                </form>
              </details>
            ) : null}
            {retryable && !job.sourceDocument.deletedAt ? (
              <form action={retryImportJobAction.bind(null, job.id)}>
                <button className="button button-primary" type="submit">
                  <RotateCcw size={14} /> Retry
                </button>
              </form>
            ) : null}
            {active ? (
              <form action={cancelImportJobAction.bind(null, job.id)}>
                <button className="button button-danger" type="submit">
                  <Square size={13} /> Cancel
                </button>
              </form>
            ) : null}
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      {job.errorMessage ? <p className="form-error">{job.errorMessage}</p> : null}
      {job.sourceDocument.jobs.length > 1 ? (
        <section className="section card">
          <div className="section-heading">
            <h2 className="section-title">Analyses for this document</h2>
            <span className="badge">{job.sourceDocument.jobs.length} jobs</span>
          </div>
          <div className="list">
            {job.sourceDocument.jobs.map((related) => (
              <Link
                className={`list-item${related.id === job.id ? " current-list-item" : ""}`}
                href={`/compendium/import/jobs/${related.id}`}
                key={related.id}
              >
                <span>
                  <strong>{PDF_CONTENT_TYPE_LABELS[pdfContentTypeForJob(related.type)]}</strong>
                  <span className="muted small block-text">
                    {related.detectedCandidates} candidates
                  </span>
                </span>
                <span className="badge">{label(related.status)}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      <section className="section card">
        <h2 className="section-title">Private document</h2>
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>Original PDF</dt>
            <dd>{job.sourceDocument.deletedAt ? "Deleted" : "Available"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Markdown</dt>
            <dd>
              {!hasMarkdown
                ? job.sourceDocument.deletedAt
                  ? "Deleted"
                  : "Not generated"
                : markdownMetadata?.extractionStatus === "PARTIAL"
                  ? "Generated partially — some pages could not be extracted"
                  : markdownMetadata?.extractionStatus === "FAILED"
                    ? "Extraction failed — no usable page content"
                    : "Generated"}
            </dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Document pages</dt>
            <dd>{job.sourceDocument.pageCount ?? markdownMetadata?.pageCount ?? "—"}</dd>
          </div>
          {hasMarkdown && markdownMetadata ? (
            <div style={{ display: "contents" }}>
              <dt>Extraction</dt>
              <dd>
                {markdownMetadata.textPages} text · {markdownMetadata.ocrPages} OCR ·{" "}
                {markdownMetadata.failedPages} failed
              </dd>
            </div>
          ) : null}
        </dl>
        {reusableMarkdown ? (
          <p className="muted small">
            Detect content reuses the saved Markdown. Regenerate Markdown extracts the PDF again and
            then detects candidates for review.
          </p>
        ) : !job.sourceDocument.deletedAt ? (
          <p className="muted small">
            Generate Markdown to inspect the extracted document and reuse it for future detection.
            Existing review candidates remain available.
          </p>
        ) : null}
        {hasMarkdown && markdownMetadata?.pageErrors.length ? (
          <details className="raw-source">
            <summary>Pages with extraction errors ({markdownMetadata.pageErrors.length})</summary>
            <ul>
              {markdownMetadata.pageErrors.map((pageError, index) => (
                <li key={`${pageError.pageNumber}-${index}`}>
                  Page {pageError.pageNumber}: {pageError.message}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <div className="stat-grid import-stats">
        <div className="stat">
          <strong className="stat-value">
            {job.processedPages} / {job.totalPages || "?"}
          </strong>
          <span className="stat-label">Pages</span>
        </div>
        {job.type === "CHARACTER_CLASS_PDF" ? (
          <>
            <div className="stat">
              <strong className="stat-value">{job.detectedClasses}</strong>
              <span className="stat-label">Classes</span>
            </div>
            <div className="stat">
              <strong className="stat-value">{job.detectedSubclasses}</strong>
              <span className="stat-label">Subclasses</span>
            </div>
            <div className="stat">
              <strong className="stat-value">{job.detectedFeatures}</strong>
              <span className="stat-label">Features</span>
            </div>
            <div className="stat">
              <strong className="stat-value">{job.progressionRows}</strong>
              <span className="stat-label">Progression rows</span>
            </div>
          </>
        ) : null}
        {job.type === "SPECIES_PDF" ? (
          <>
            <div className="stat">
              <strong className="stat-value">{job.detectedSpecies}</strong>
              <span className="stat-label">Species</span>
            </div>
            <div className="stat">
              <strong className="stat-value">{job.detectedVariants}</strong>
              <span className="stat-label">Variants</span>
            </div>
            <div className="stat">
              <strong className="stat-value">{job.detectedFeatures}</strong>
              <span className="stat-label">Traits</span>
            </div>
          </>
        ) : null}
        {job.type === "BACKGROUND_PDF" ? (
          <>
            <div className="stat">
              <strong className="stat-value">{job.detectedBackgrounds}</strong>
              <span className="stat-label">Backgrounds</span>
            </div>
            <div className="stat">
              <strong className="stat-value">{job.characteristicTables}</strong>
              <span className="stat-label">Characteristic tables</span>
            </div>
          </>
        ) : null}
        <div className="stat">
          <strong className="stat-value">{job.currentPage || "—"}</strong>
          <span className="stat-label">Current page</span>
        </div>
        <div className="stat">
          <strong className="stat-value">{job.nativePages}</strong>
          <span className="stat-label">Native text</span>
        </div>
        <div className="stat">
          <strong className="stat-value">{warnings}</strong>
          <span className="stat-label">Warnings</span>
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
            <dt>Import type</dt>
            <dd>{label(job.type.replace("_PDF", ""))}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Current stage</dt>
            <dd>{label(job.status)}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Elapsed time</dt>
            <dd>{elapsed(job.startedAt, job.completedAt)}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Last heartbeat</dt>
            <dd>{job.lastHeartbeatAt?.toLocaleString() ?? "—"}</dd>
          </div>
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
        </dl>
        <details className="raw-source">
          <summary>Technical details</summary>
          <dl className="detail-list">
            <div style={{ display: "contents" }}>
              <dt>Versions</dt>
              <dd>
                Extractor {job.extractorVersion ?? "—"} · Parser {job.parserVersion ?? "—"} ·{" "}
                {job.ocrEngine ?? "OCR not used"} {job.ocrVersion ?? ""}
              </dd>
            </div>
            <div style={{ display: "contents" }}>
              <dt>Retry source</dt>
              <dd>{job.retryOfJobId ?? "—"}</dd>
            </div>
            <div style={{ display: "contents" }}>
              <dt>Extraction mode</dt>
              <dd>
                {job.reuseExtraction ? "Reuse saved document / extraction" : "Full processing"}
              </dd>
            </div>
            {hasMarkdown && markdownMetadata ? (
              <div style={{ display: "contents" }}>
                <dt>Markdown extraction version</dt>
                <dd>{markdownMetadata.extractionVersion}</dd>
              </div>
            ) : null}
          </dl>
          <pre>{JSON.stringify(job.pageMetadata, null, 2)}</pre>
        </details>
        {candidates.length ? (
          <div className="form-actions">
            <Link
              className="button button-primary"
              href={`/compendium/import/jobs/${job.id}/review`}
            >
              Review candidates
            </Link>
            <Link
              className="button"
              href={
                job.type === "SPELL_PDF"
                  ? "/compendium/spells"
                  : job.type === "MAGIC_ITEM_PDF"
                    ? "/compendium/magic-items"
                    : job.type === "CHARACTER_CLASS_PDF"
                      ? "/compendium/classes"
                      : job.type === "FEAT_PDF"
                        ? "/compendium/feats"
                        : job.type === "SPECIES_PDF"
                          ? "/compendium/species"
                          : job.type === "BACKGROUND_PDF"
                            ? "/compendium/backgrounds"
                            : "/compendium/monsters"
              }
            >
              Open Compendium
            </Link>
          </div>
        ) : active ? (
          <p className="muted small">
            This page refreshes automatically while the local worker is running.
          </p>
        ) : (
          <p className="muted small">
            No complete{" "}
            {job.type === "SPELL_PDF"
              ? "spell"
              : job.type === "MAGIC_ITEM_PDF"
                ? "magic item"
                : job.type === "CHARACTER_CLASS_PDF"
                  ? "class or subclass"
                  : job.type === "FEAT_PDF"
                    ? "feat"
                    : job.type === "SPECIES_PDF"
                      ? "Species or Variant"
                      : job.type === "BACKGROUND_PDF"
                        ? "Background"
                        : "monster"}{" "}
            candidates were detected.
          </p>
        )}
      </section>
      {!documentActive ? (
        <section className="section danger-zone">
          <h2 className="section-title">Document cleanup</h2>
          {!job.sourceDocument.deletedAt ? (
            <>
              <p className="muted small">
                Delete the private PDF and generated Markdown while retaining the import history and
                provenance metadata.
              </p>
              <form action={deleteSourceDocumentAction.bind(null, job.sourceDocument.id)}>
                <button className="button button-danger" type="submit">
                  <Trash2 size={14} /> Delete private document
                </button>
              </form>
            </>
          ) : null}
          <p className="muted small">
            Remove the document record, every analysis and all review candidates. Imported
            Compendium entries remain available. The same PDF can then be uploaded again.
          </p>
          <form action={purgeSourceDocumentAction.bind(null, job.sourceDocument.id)}>
            <button className="button button-danger" type="submit">
              <Trash2 size={14} /> Remove document and import history
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
