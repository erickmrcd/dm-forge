import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ExternalLink, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import {
  candidateMagicItemSchema,
  candidateSpellSchema,
  type CandidateMagicItemData,
  type CandidateSpellData,
} from "@/features/pdf-import/schemas";
import {
  approveContentCandidateAction,
  importHighConfidenceContentAction,
  rejectContentCandidateAction,
  saveCandidateReviewAction,
} from "./actions";
import { ReviewDiagnostics } from "./review-diagnostics";
import { isBulkImportable, validationFromPersisted } from "@/features/pdf-import/validation";
import {
  matchesReviewFilter,
  normalizedReviewFilter,
  ReviewQueueFilters,
  reviewPriority,
} from "./review-queue-filters";

const pending = new Set(["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"]);

function TextField({
  label,
  name,
  value,
  type = "text",
  wide = false,
}: {
  label: string;
  name: string;
  value: string | number | null;
  type?: "text" | "number";
  wide?: boolean;
}) {
  return (
    <div className={`field${wide ? " field-wide" : ""}`}>
      <label htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} type={type} defaultValue={value ?? ""} />
    </div>
  );
}

function SpellEditor({ data }: { data: CandidateSpellData }) {
  return (
    <div className="form-grid">
      <TextField label="Name" name="name" value={data.name} wide />
      <TextField label="Level (0–9)" name="level" value={data.level} type="number" />
      <div className="field">
        <label htmlFor="school">School</label>
        <select className="input" id="school" name="school" defaultValue={data.school ?? ""}>
          <option value="">Select school</option>
          {[
            "ABJURATION",
            "CONJURATION",
            "DIVINATION",
            "ENCHANTMENT",
            "EVOCATION",
            "ILLUSION",
            "NECROMANCY",
            "TRANSMUTATION",
          ].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      <TextField label="Casting time" name="castingTime" value={data.castingTime} />
      <TextField label="Range" name="range" value={data.range} />
      <TextField label="Duration" name="duration" value={data.duration} />
      <TextField
        label="Material description"
        name="materialDescription"
        value={data.materialDescription}
        wide
      />
      <div className="field field-wide actions">
        <label>
          <input type="checkbox" name="verbal" defaultChecked={data.verbal} /> Verbal
        </label>
        <label>
          <input type="checkbox" name="somatic" defaultChecked={data.somatic} /> Somatic
        </label>
        <label>
          <input type="checkbox" name="material" defaultChecked={data.material} /> Material
        </label>
        <label>
          <input type="checkbox" name="concentration" defaultChecked={data.concentration} />{" "}
          Concentration
        </label>
        <label>
          <input type="checkbox" name="ritual" defaultChecked={data.ritual} /> Ritual
        </label>
      </div>
      <div className="field field-wide">
        <label htmlFor="description">Description</label>
        <textarea
          className="input"
          id="description"
          name="description"
          defaultValue={data.description}
        />
      </div>
      <div className="field field-wide">
        <label htmlFor="higherLevels">At higher levels</label>
        <textarea
          className="input"
          id="higherLevels"
          name="higherLevels"
          defaultValue={data.higherLevels ?? ""}
        />
      </div>
      <TextField
        label="Classes (comma separated)"
        name="classNames"
        value={data.classNames.join(", ")}
        wide
      />
    </div>
  );
}

function ItemEditor({ data }: { data: CandidateMagicItemData }) {
  return (
    <div className="form-grid">
      <TextField label="Name" name="name" value={data.name} wide />
      <div className="field">
        <label htmlFor="category">Category</label>
        <select className="input" id="category" name="category" defaultValue={data.category}>
          {[
            "ARMOR",
            "POTION",
            "RING",
            "ROD",
            "SCROLL",
            "STAFF",
            "WAND",
            "WEAPON",
            "WONDROUS_ITEM",
            "OTHER",
          ].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="rarity">Rarity</label>
        <select className="input" id="rarity" name="rarity" defaultValue={data.rarity}>
          {[
            "COMMON",
            "UNCOMMON",
            "RARE",
            "VERY_RARE",
            "LEGENDARY",
            "ARTIFACT",
            "VARIES",
            "UNKNOWN",
          ].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      <div className="field field-wide">
        <label>
          <input
            type="checkbox"
            name="requiresAttunement"
            defaultChecked={data.requiresAttunement}
          />{" "}
          Requires attunement
        </label>
      </div>
      <TextField
        label="Attunement requirements"
        name="attunementRequirements"
        value={data.attunementRequirements}
        wide
      />
      <div className="field field-wide">
        <label htmlFor="description">Description</label>
        <textarea
          className="input"
          id="description"
          name="description"
          defaultValue={data.description}
        />
      </div>
    </div>
  );
}

export async function ContentCandidateReview({
  jobId,
  query,
}: {
  jobId: string;
  query: { candidate?: string; error?: string; notice?: string; filter?: string };
}) {
  const base = await prisma.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  if (!base || (base.type !== "SPELL_PDF" && base.type !== "MAGIC_ITEM_PDF")) notFound();
  const isSpell = base.type === "SPELL_PDF";
  const candidates = isSpell
    ? await prisma.spellImportCandidate.findMany({
        where: { importJobId: jobId },
        select: {
          id: true,
          sourcePageStart: true,
          sourcePageEnd: true,
          status: true,
          confidenceLevel: true,
          validationIssues: true,
          validationErrors: true,
          warnings: true,
          duplicateSpellId: true,
        },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      })
    : await prisma.magicItemImportCandidate.findMany({
        where: { importJobId: jobId },
        select: {
          id: true,
          sourcePageStart: true,
          sourcePageEnd: true,
          status: true,
          confidenceLevel: true,
          validationIssues: true,
          validationErrors: true,
          warnings: true,
          duplicateMagicItemId: true,
        },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      });
  const filter = normalizedReviewFilter(query.filter);
  const visibleCandidates = candidates
    .filter((candidate) => matchesReviewFilter(candidate, filter))
    .sort(
      (left, right) =>
        reviewPriority(left) - reviewPriority(right) ||
        left.sourcePageStart - right.sourcePageStart,
    );
  const selectedSummary =
    visibleCandidates.find((item) => item.id === query.candidate) ??
    visibleCandidates.find((item) => pending.has(item.status)) ??
    visibleCandidates[0];
  const rawSelected = selectedSummary
    ? isSpell
      ? await prisma.spellImportCandidate.findUnique({
          where: { id: selectedSummary.id },
          include: {
            duplicateSpell: { include: { sources: { include: { sourceBook: true } } } },
            importedSpell: true,
          },
        })
      : await prisma.magicItemImportCandidate.findUnique({
          where: { id: selectedSummary.id },
          include: {
            duplicateMagicItem: { include: { sources: { include: { sourceBook: true } } } },
            importedMagicItem: true,
          },
        })
    : null;
  const selected = rawSelected
    ? {
        ...rawSelected,
        duplicate:
          "duplicateSpell" in rawSelected
            ? rawSelected.duplicateSpell
            : rawSelected.duplicateMagicItem,
      }
    : null;
  const parsed = selected
    ? isSpell
      ? candidateSpellSchema.safeParse(selected.reviewedData ?? selected.parsedData)
      : candidateMagicItemSchema.safeParse(selected.reviewedData ?? selected.parsedData)
    : null;
  const data = parsed?.success ? parsed.data : null;
  const counts = {
    high: candidates.filter((item) => item.confidenceLevel === "HIGH").length,
    review: candidates.filter((item) => item.status === "NEEDS_REVIEW").length,
    failed: candidates.filter((item) => item.status === "FAILED").length,
    imported: candidates.filter((item) => item.status === "IMPORTED").length,
  };
  const bulk = candidates.filter((item) =>
    isBulkImportable({
      confidenceLevel: item.confidenceLevel,
      status: item.status,
      hasDuplicate:
        "duplicateSpellId" in item
          ? Boolean(item.duplicateSpellId)
          : Boolean(item.duplicateMagicItemId),
      validation: validationFromPersisted(
        item.validationIssues,
        item.validationErrors,
        item.warnings,
      ),
    }),
  ).length;
  const contentType = isSpell ? "SPELLS" : "MAGIC_ITEMS";
  const selectedValidation = selected
    ? validationFromPersisted(
        selected.validationIssues,
        selected.validationErrors,
        selected.warnings,
      )
    : { valid: false, issues: [] };
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Import · Review"
        title={`${isSpell ? "Spell" : "Magic item"} review`}
        description={`${base.sourceDocument.sourceBook?.title ?? base.sourceDocument.title} · ${candidates.length} detected · ${counts.imported} imported`}
        actions={
          <Link className="button" href={`/compendium/import/jobs/${jobId}`}>
            Back to job
          </Link>
        }
      />
      {query.error ? <p className="form-error">{query.error}</p> : null}
      {query.notice ? <p className="form-notice">{query.notice}</p> : null}
      <div className="review-summary">
        <span>
          <strong>{candidates.length}</strong> Detected
        </span>
        <span>
          <strong>{counts.high}</strong> High confidence
        </span>
        <span>
          <strong>{counts.review}</strong> Needs review
        </span>
        <span>
          <strong>{counts.failed}</strong> Failed
        </span>
        <span>
          <strong>{counts.imported}</strong> Imported
        </span>
        {bulk ? (
          <form action={importHighConfidenceContentAction.bind(null, jobId, base.type)}>
            <button className="button button-primary" type="submit">
              Import all high-confidence ({bulk})
            </button>
          </form>
        ) : null}
      </div>
      <ReviewQueueFilters jobId={jobId} active={filter} />
      <nav className="candidate-strip" aria-label="Import candidates">
        {visibleCandidates.map((candidate, index) => (
          <Link
            className={`candidate-chip${candidate.id === selected?.id ? " active" : ""}`}
            href={`/compendium/import/jobs/${jobId}/review?candidate=${candidate.id}&filter=${filter}`}
            key={candidate.id}
          >
            <strong>{index + 1}</strong>
            <span>
              p. {candidate.sourcePageStart}
              {candidate.sourcePageEnd > candidate.sourcePageStart
                ? `–${candidate.sourcePageEnd}`
                : ""}
            </span>
            <span>{candidate.status.toLowerCase().replaceAll("_", " ")}</span>
          </Link>
        ))}
      </nav>
      {!selected ? (
        <p className="empty">No candidates were detected.</p>
      ) : !data ? (
        <p className="form-error">
          This candidate contains invalid structured data. Its raw text is preserved.
        </p>
      ) : (
        <div className="review-layout">
          <section className="review-source card">
            <div className="section-heading">
              <h2 className="section-title">
                Source page{selected.sourcePageEnd > selected.sourcePageStart ? "s" : ""}
              </h2>
              <span className="badge">
                {selected.sourcePageStart}
                {selected.sourcePageEnd > selected.sourcePageStart
                  ? `–${selected.sourcePageEnd}`
                  : ""}
              </span>
            </div>
            {base.sourceDocument.deletedAt ? (
              <p className="empty">The private PDF has been deleted.</p>
            ) : (
              <>
                <iframe
                  className="source-frame"
                  src={`/api/source-documents/${base.sourceDocument.id}#page=${selected.sourcePageStart}`}
                  name={`source-viewer-${selected.id}`}
                  loading="lazy"
                  title={`Source page ${selected.sourcePageStart}`}
                />
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${base.sourceDocument.id}#page=${selected.sourcePageStart}`}
                  target="_blank"
                >
                  <ExternalLink size={13} /> Open source page
                </Link>
              </>
            )}
            <details className="raw-source">
              <summary>Extracted source text</summary>
              <pre>{selected.rawText}</pre>
            </details>
          </section>
          <section className="review-editor card">
            <div className="section-heading">
              <div>
                <h2 className="section-title">Parsed {isSpell ? "spell" : "magic item"}</h2>
                <p className="muted small">
                  Confidence {Math.round(Number(selected.confidence) * 100)}% ·{" "}
                  {selected.confidenceLevel.toLowerCase()} ·{" "}
                  {selected.extractionMethod.toLowerCase()}
                </p>
              </div>
              <span className="badge">
                {base.sourceDocument.sourceBook?.title ?? "Private source"}
              </span>
            </div>
            <ReviewDiagnostics
              validationIssues={selected.validationIssues}
              validationErrors={selected.validationErrors}
              warnings={selected.warnings}
              fieldConfidence={selected.fieldConfidence}
              sourceDocumentId={base.sourceDocument.id}
              sourceTarget={`source-viewer-${selected.id}`}
            />
            <form action={approveContentCandidateAction.bind(null, selected.id)}>
              <input type="hidden" name="contentType" value={contentType} />
              <input type="hidden" name="jobId" value={jobId} />
              {isSpell ? (
                <SpellEditor data={data as CandidateSpellData} />
              ) : (
                <ItemEditor data={data as CandidateMagicItemData} />
              )}
              {selected.duplicate ? (
                <div className="duplicate-panel">
                  <h3>Possible duplicate</h3>
                  <p>
                    Existing: <strong>{selected.duplicate.name}</strong> ·{" "}
                    {selected.duplicate.sourceReference || selected.duplicate.sourceType} ·{" "}
                    {selected.duplicate.ruleset} ·{" "}
                    {"level" in selected.duplicate
                      ? `level ${selected.duplicate.level} · ${selected.duplicate.school}`
                      : `${selected.duplicate.category} · ${selected.duplicate.rarity}`}
                  </p>
                  <p>
                    Candidate: <strong>{data.name}</strong> ·{" "}
                    {base.sourceDocument.sourceBook?.title} ·{" "}
                    {base.sourceDocument.sourceBook?.ruleset} ·{" "}
                    {isSpell
                      ? `level ${(data as CandidateSpellData).level ?? "?"} · ${(data as CandidateSpellData).school ?? "?"}`
                      : `${(data as CandidateMagicItemData).category} · ${(data as CandidateMagicItemData).rarity}`}
                  </p>
                  <label>
                    <input type="radio" name="duplicateResolution" value="ADD_SOURCE" required />{" "}
                    Add source
                  </label>
                  <label>
                    <input type="radio" name="duplicateResolution" value="KEEP_SEPARATE" /> Keep
                    separate
                  </label>
                  <label>
                    <input type="radio" name="duplicateResolution" value="REPLACE" /> Replace
                  </label>
                  <label>
                    <input type="radio" name="duplicateResolution" value="SKIP" /> Skip
                  </label>
                </div>
              ) : (
                <input type="hidden" name="duplicateResolution" value="KEEP_SEPARATE" />
              )}
              <div className="form-actions">
                <button
                  className="button"
                  type="submit"
                  formAction={saveCandidateReviewAction.bind(null, selected.id)}
                >
                  Save changes
                </button>
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={!selectedValidation.valid}
                  title={
                    selectedValidation.valid
                      ? "Approve and import"
                      : "Save corrections and resolve validation errors first"
                  }
                >
                  <Check size={14} /> Approve and import
                </button>
              </div>
            </form>
            <form action={rejectContentCandidateAction.bind(null, selected.id)}>
              <input type="hidden" name="contentType" value={contentType} />
              <input type="hidden" name="jobId" value={jobId} />
              <button className="button button-danger" type="submit">
                <X size={14} /> Reject
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
