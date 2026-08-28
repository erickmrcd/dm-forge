import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSearch, RefreshCw, RotateCcw, Square, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import { reconcileStalePdfImportJobs } from "@/features/pdf-import/job-control";
import {
  cancelImportJobAction,
  deleteSourceDocumentAction,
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
      sourceDocument: { include: { sourceBook: true } },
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
  const retryable = ["INTERRUPTED", "FAILED", "CANCELLED"].includes(job.status);
  const reusableExtraction = Array.isArray(job.pageMetadata) && job.pageMetadata.length > 0;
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
            {!active && !retryable && !job.sourceDocument.deletedAt ? (
              <form action={reprocessDocumentAction.bind(null, job.sourceDocument.id)}>
                <select
                  className="input"
                  name="contentType"
                  defaultValue={
                    job.type === "SPELL_PDF"
                      ? "SPELLS"
                      : job.type === "MAGIC_ITEM_PDF"
                        ? "MAGIC_ITEMS"
                        : job.type === "CHARACTER_CLASS_PDF"
                          ? "CHARACTER_CLASSES"
                          : job.type === "FEAT_PDF"
                            ? "FEATS"
                            : job.type === "SPECIES_PDF"
                              ? "SPECIES"
                              : job.type === "BACKGROUND_PDF"
                                ? "BACKGROUNDS"
                                : "MONSTERS"
                  }
                >
                  <option value="MONSTERS">Monsters</option>
                  <option value="SPELLS">Spells</option>
                  <option value="MAGIC_ITEMS">Magic Items</option>
                  <option value="CHARACTER_CLASSES">Classes / Subclasses</option>
                  <option value="FEATS">Feats</option>
                  <option value="SPECIES">Species</option>
                  <option value="BACKGROUNDS">Backgrounds</option>
                </select>
                <button className="button" name="mode" type="submit" value="FULL">
                  <RefreshCw size={14} /> Reprocess
                </button>
                {reusableExtraction ? (
                  <button className="button" name="mode" type="submit" value="REUSE_EXTRACTION">
                    <RotateCcw size={14} /> Reuse OCR, rerun parser
                  </button>
                ) : null}
              </form>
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
              <dd>{job.reuseExtraction ? "Reused prior OCR/extraction" : "Full processing"}</dd>
            </div>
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
      {!active && !job.sourceDocument.deletedAt ? (
        <section className="section danger-zone">
          <h2 className="section-title">Private document</h2>
          <p className="muted small">
            Deleting the PDF removes the source-page link. Imported Compendium records and
            provenance metadata remain available.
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
