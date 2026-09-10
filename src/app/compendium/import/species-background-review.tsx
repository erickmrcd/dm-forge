import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ExternalLink, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import {
  candidateBackgroundSchema,
  candidateSpeciesSchema,
  type CandidateBackgroundData,
  type CandidateSpeciesData,
} from "@/features/pdf-import/schemas";
import {
  approveContentCandidateAction,
  importHighConfidenceBackgroundAction,
  importHighConfidenceSpeciesAction,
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
const json = (value: unknown) => JSON.stringify(value, null, 2);

function TextField({
  label,
  name,
  value,
  type = "text",
}: {
  label: string;
  name: string;
  value: string | number | null;
  type?: "text" | "number";
}) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} type={type} defaultValue={value ?? ""} />
    </div>
  );
}

function JsonField({ label, name, value }: { label: string; name: string; value: unknown }) {
  return (
    <div className="field field-wide">
      <label htmlFor={name}>{label} (JSON)</label>
      <textarea className="input code-input" id={name} name={name} defaultValue={json(value)} />
    </div>
  );
}

function SpeciesEditor({
  data,
  parentSpecies,
  defaultParentId,
}: {
  data: CandidateSpeciesData;
  parentSpecies: Array<{ id: string; name: string }>;
  defaultParentId?: string;
}) {
  if (data.candidateKind === "VARIANT") {
    return (
      <div className="form-grid">
        <TextField label="Variant name" name="name" value={data.variant.name} />
        <div className="field">
          <label htmlFor="variantType">Variant type</label>
          <select
            className="input"
            id="variantType"
            name="variantType"
            defaultValue={data.variant.variantType}
          >
            <option value="SUBRACE">Subrace</option>
            <option value="VARIANT">Variant</option>
            <option value="LINEAGE">Lineage</option>
            <option value="OTHER">Other / Heritage</option>
          </select>
        </div>
        <TextField
          label="Source terminology"
          name="sourceEntityTerm"
          value={data.variant.sourceEntityTerm}
        />
        <TextField
          label="Detected parent name"
          name="parentSpeciesName"
          value={data.parentSpeciesName}
        />
        <div className="field field-wide">
          <label htmlFor="parentSpeciesId">Parent Species</label>
          <select
            className="input"
            id="parentSpeciesId"
            name="parentSpeciesId"
            defaultValue={defaultParentId ?? ""}
            required
          >
            <option value="" disabled>
              Select parent Species…
            </option>
            {parentSpecies.map((species) => (
              <option key={species.id} value={species.id}>
                {species.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field field-wide">
          <label htmlFor="description">Description</label>
          <textarea
            className="input"
            id="description"
            name="description"
            defaultValue={data.variant.description ?? ""}
          />
        </div>
        <TextField
          label="Ability score source text"
          name="abilityScoreSourceText"
          value={data.variant.abilityScoreSourceText}
        />
        <JsonField
          label="Ability score bonuses"
          name="abilityScoreBonusesJson"
          value={data.variant.abilityScoreBonuses}
        />
        <JsonField label="Variant traits" name="traitsJson" value={data.variant.traits} />
      </div>
    );
  }
  return (
    <div className="form-grid">
      <TextField label="Name" name="name" value={data.name} />
      <TextField label="Source terminology" name="sourceEntityTerm" value={data.sourceEntityTerm} />
      <div className="field field-wide">
        <label htmlFor="description">Description</label>
        <textarea
          className="input"
          id="description"
          name="description"
          defaultValue={data.description ?? ""}
        />
      </div>
      <div className="field">
        <label htmlFor="size">Size</label>
        <select className="input" id="size" name="size" defaultValue={data.size ?? ""}>
          <option value="">Multiple / unspecified</option>
          {["TINY", "SMALL", "MEDIUM", "LARGE", "HUGE", "GARGANTUAN"].map((size) => (
            <option key={size} value={size}>
              {size.toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      <TextField label="Size source text" name="sizeSourceText" value={data.sizeSourceText} />
      <JsonField label="Size options" name="sizeOptionsJson" value={data.sizeOptions} />
      <TextField label="Speed (display)" name="speed" value={data.speed} />
      <TextField label="Walk speed" name="walkSpeed" value={data.walkSpeed} type="number" />
      <TextField label="Fly speed" name="flySpeed" value={data.flySpeed} type="number" />
      <TextField label="Swim speed" name="swimSpeed" value={data.swimSpeed} type="number" />
      <TextField label="Climb speed" name="climbSpeed" value={data.climbSpeed} type="number" />
      <TextField label="Creature type" name="creatureType" value={data.creatureType} />
      <TextField label="Typical alignment" name="typicalAlignment" value={data.typicalAlignment} />
      <TextField label="Age" name="ageDescription" value={data.ageDescription} />
      <TextField label="Languages" name="languages" value={data.languages.join(", ")} />
      <TextField
        label="Language choice count"
        name="languageChoiceCount"
        value={data.languageChoiceCount}
        type="number"
      />
      <TextField
        label="Language choice text"
        name="languageChoiceDescription"
        value={data.languageChoiceDescription}
      />
      <TextField
        label="Ability score source text"
        name="abilityScoreSourceText"
        value={data.abilityScoreSourceText}
      />
      <JsonField
        label="Ability score bonuses"
        name="abilityScoreBonusesJson"
        value={data.abilityScoreBonuses}
      />
      <JsonField label="Traits" name="traitsJson" value={data.traits} />
      <JsonField label="Variants and Variant traits" name="variantsJson" value={data.variants} />
    </div>
  );
}

function BackgroundEditor({ data }: { data: CandidateBackgroundData }) {
  return (
    <div className="form-grid">
      <TextField label="Name" name="name" value={data.name} />
      <div className="field field-wide">
        <label htmlFor="description">Description</label>
        <textarea
          className="input"
          id="description"
          name="description"
          defaultValue={data.description ?? ""}
        />
      </div>
      <TextField
        label="Skill proficiencies"
        name="skillProficiencies"
        value={data.skillProficiencies.join(", ")}
      />
      <TextField
        label="Tool proficiencies"
        name="toolProficiencies"
        value={data.toolProficiencies.join(", ")}
      />
      <TextField label="Languages" name="languages" value={data.languages.join(", ")} />
      <TextField
        label="Language choice count"
        name="languageChoiceCount"
        value={data.languageChoiceCount}
        type="number"
      />
      <TextField
        label="Language choice text"
        name="languageChoiceDescription"
        value={data.languageChoiceDescription}
      />
      <div className="field field-wide">
        <label htmlFor="equipmentDescription">Equipment</label>
        <textarea
          className="input"
          id="equipmentDescription"
          name="equipmentDescription"
          defaultValue={data.equipmentDescription ?? ""}
        />
      </div>
      <TextField label="Starting gold" name="startingGold" value={data.startingGold} />
      <TextField label="Origin Feat" name="originFeatText" value={data.originFeatText} />
      <JsonField
        label="Ability score options"
        name="abilityScoreOptionsJson"
        value={data.abilityScoreOptions}
      />
      <JsonField
        label="Equipment entries"
        name="equipmentEntriesJson"
        value={data.equipmentEntries}
      />
      <JsonField label="Features" name="featuresJson" value={data.features} />
      <JsonField
        label="Suggested characteristic tables"
        name="characteristicTablesJson"
        value={data.characteristicTables}
      />
    </div>
  );
}

export async function SpeciesBackgroundReview({
  jobId,
  query,
}: {
  jobId: string;
  query: { candidate?: string; error?: string; notice?: string; filter?: string };
}) {
  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  if (!job || (job.type !== "SPECIES_PDF" && job.type !== "BACKGROUND_PDF")) notFound();
  const isSpecies = job.type === "SPECIES_PDF";
  const candidates = isSpecies
    ? await prisma.speciesImportCandidate.findMany({
        where: { importJobId: job.id },
        select: {
          id: true,
          sourcePageStart: true,
          sourcePageEnd: true,
          status: true,
          confidenceLevel: true,
          validationIssues: true,
          validationErrors: true,
          warnings: true,
          duplicateSpeciesId: true,
          duplicateVariantId: true,
        },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      })
    : await prisma.backgroundImportCandidate.findMany({
        where: { importJobId: job.id },
        select: {
          id: true,
          sourcePageStart: true,
          sourcePageEnd: true,
          status: true,
          confidenceLevel: true,
          validationIssues: true,
          validationErrors: true,
          warnings: true,
          duplicateBackgroundId: true,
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
    visibleCandidates.find((candidate) => candidate.id === query.candidate) ??
    visibleCandidates.find((candidate) => pending.has(candidate.status)) ??
    visibleCandidates[0];
  const selected = selectedSummary
    ? isSpecies
      ? await prisma.speciesImportCandidate.findUnique({
          where: { id: selectedSummary.id },
          include: {
            duplicateSpecies: true,
            duplicateVariant: true,
            importedSpecies: true,
            importedVariant: true,
          },
        })
      : await prisma.backgroundImportCandidate.findUnique({
          where: { id: selectedSummary.id },
          include: { duplicateBackground: true, importedBackground: true },
        })
    : null;
  const parsed = selected
    ? isSpecies
      ? candidateSpeciesSchema.safeParse(selected.reviewedData ?? selected.parsedData)
      : candidateBackgroundSchema.safeParse(selected.reviewedData ?? selected.parsedData)
    : null;
  const data = parsed?.success ? parsed.data : null;
  const duplicate = selected
    ? isSpecies && "duplicateSpecies" in selected
      ? (selected.duplicateSpecies ?? selected.duplicateVariant)
      : "duplicateBackground" in selected
        ? selected.duplicateBackground
        : null
    : null;
  const parentSpecies = isSpecies
    ? await prisma.species.findMany({
        where: { ruleset: job.sourceDocument.sourceBook?.ruleset ?? "OTHER" },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const defaultParentId =
    selected && "matchedParentSpeciesId" in selected
      ? (selected.matchedParentSpeciesId ?? undefined)
      : undefined;
  const bulkEligible = candidates.filter((candidate) =>
    isBulkImportable({
      confidenceLevel: candidate.confidenceLevel,
      status: candidate.status,
      hasDuplicate:
        "duplicateSpeciesId" in candidate
          ? Boolean(candidate.duplicateSpeciesId || candidate.duplicateVariantId)
          : Boolean(candidate.duplicateBackgroundId),
      validation: validationFromPersisted(
        candidate.validationIssues,
        candidate.validationErrors,
        candidate.warnings,
      ),
    }),
  ).length;
  const selectedValidation = selected
    ? validationFromPersisted(
        selected.validationIssues,
        selected.validationErrors,
        selected.warnings,
      )
    : { valid: false, issues: [] };
  const counts = {
    detected: candidates.length,
    high: candidates.filter((candidate) => candidate.confidenceLevel === "HIGH").length,
    review: candidates.filter((candidate) => candidate.status === "NEEDS_REVIEW").length,
    imported: candidates.filter((candidate) => candidate.status === "IMPORTED").length,
  };
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Import · Review"
        title={`${isSpecies ? "Species" : "Background"} import review`}
        description={`${job.sourceDocument.sourceBook?.title ?? job.sourceDocument.title} · ${counts.detected} detected · ${counts.imported} imported`}
        actions={
          <Link className="button" href={`/compendium/import/jobs/${job.id}`}>
            Back to job
          </Link>
        }
      />
      {query.error ? <p className="form-error">{query.error}</p> : null}
      {query.notice ? <p className="form-notice">{query.notice}</p> : null}
      <div className="review-summary">
        <span>
          <strong>{counts.detected}</strong> Detected
        </span>
        <span>
          <strong>{counts.high}</strong> High confidence
        </span>
        <span>
          <strong>{counts.review}</strong> Needs review
        </span>
        <span>
          <strong>{counts.imported}</strong> Imported
        </span>
        {bulkEligible ? (
          <form
            action={
              isSpecies
                ? importHighConfidenceSpeciesAction.bind(null, job.id)
                : importHighConfidenceBackgroundAction.bind(null, job.id)
            }
          >
            <button className="button button-primary" type="submit">
              Import all valid ({bulkEligible})
            </button>
          </form>
        ) : null}
      </div>
      <ReviewQueueFilters jobId={job.id} active={filter} />
      {visibleCandidates.length ? (
        <nav className="candidate-strip" aria-label="Import candidates">
          {visibleCandidates.map((candidate, index) => (
            <Link
              className={`candidate-chip${candidate.id === selected?.id ? " active" : ""}`}
              href={`/compendium/import/jobs/${job.id}/review?candidate=${candidate.id}&filter=${filter}`}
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
      ) : null}
      {!selected ? (
        <p className="empty">No candidates were detected in this document.</p>
      ) : !data ? (
        <p className="form-error">This candidate contains invalid structured data.</p>
      ) : (
        <div className="review-layout">
          <section className="review-source card">
            <div className="section-heading">
              <h2 className="section-title">Source</h2>
              <span className="badge">
                pages {selected.sourcePageStart}
                {selected.sourcePageEnd > selected.sourcePageStart
                  ? `–${selected.sourcePageEnd}`
                  : ""}
              </span>
            </div>
            {!job.sourceDocument.deletedAt ? (
              <>
                <iframe
                  className="source-frame"
                  src={`/api/source-documents/${job.sourceDocument.id}#page=${selected.sourcePageStart}`}
                  name={`source-viewer-${selected.id}`}
                  loading="lazy"
                  title="Candidate source"
                />
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${job.sourceDocument.id}#page=${selected.sourcePageStart}`}
                  target="_blank"
                >
                  <ExternalLink size={13} /> Open source
                </Link>
              </>
            ) : (
              <p className="empty">The private PDF has been deleted.</p>
            )}
            <details className="raw-source">
              <summary>Raw source fragments</summary>
              <pre>{selected.rawText}</pre>
            </details>
          </section>
          <section className="review-editor card">
            <div className="section-heading">
              <div>
                <h2 className="section-title">
                  {isSpecies && "candidateKind" in data ? data.candidateKind : "BACKGROUND"}
                </h2>
                <p className="muted small">
                  Confidence {Math.round(Number(selected.confidence) * 100)}% ·{" "}
                  {selected.extractionMethod.toLowerCase()}
                </p>
              </div>
              <span className="badge">{job.sourceDocument.sourceBook?.title}</span>
            </div>
            <ReviewDiagnostics
              validationIssues={selected.validationIssues}
              validationErrors={selected.validationErrors}
              warnings={selected.warnings}
              fieldConfidence={selected.fieldConfidence}
              sourceDocumentId={job.sourceDocument.id}
              sourceTarget={`source-viewer-${selected.id}`}
            />
            <form action={approveContentCandidateAction.bind(null, selected.id)}>
              <input
                type="hidden"
                name="contentType"
                value={isSpecies ? "SPECIES" : "BACKGROUNDS"}
              />
              <input type="hidden" name="jobId" value={job.id} />
              {isSpecies ? (
                <SpeciesEditor
                  data={data as CandidateSpeciesData}
                  parentSpecies={parentSpecies}
                  defaultParentId={defaultParentId}
                />
              ) : (
                <BackgroundEditor data={data as CandidateBackgroundData} />
              )}
              {duplicate ? (
                <fieldset className="duplicate-card">
                  <legend>Possible existing entry</legend>
                  <p>
                    Existing: <strong>{duplicate.name}</strong> ·{" "}
                    {duplicate.sourceReference || duplicate.sourceType} · {duplicate.ruleset} ·{" "}
                    {"variantType" in duplicate
                      ? duplicate.variantType
                      : "size" in duplicate
                        ? `${duplicate.size ?? "unknown size"} · ${duplicate.speed ?? "speed not set"}`
                        : `${duplicate.skillProficiencies.length} skill proficiencies`}
                  </p>
                  <p>
                    Candidate source: {job.sourceDocument.sourceBook?.title} ·{" "}
                    {job.sourceDocument.sourceBook?.ruleset}
                  </p>
                  <select className="input" name="duplicateResolution" defaultValue="" required>
                    <option value="" disabled>
                      Choose…
                    </option>
                    <option value="ADD_SOURCE">Add source</option>
                    <option value="REPLACE">Replace after review</option>
                    <option value="KEEP_SEPARATE">Keep separate</option>
                    <option value="SKIP">Skip</option>
                  </select>
                </fieldset>
              ) : (
                <input type="hidden" name="duplicateResolution" value="KEEP_SEPARATE" />
              )}
              <div className="form-actions">
                {pending.has(selected.status) ? (
                  <>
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
                  </>
                ) : (
                  <span className="muted small">Candidate resolved.</span>
                )}
              </div>
            </form>
            {pending.has(selected.status) ? (
              <form
                action={rejectContentCandidateAction.bind(null, selected.id)}
                className="reject-form"
              >
                <input
                  type="hidden"
                  name="contentType"
                  value={isSpecies ? "SPECIES" : "BACKGROUNDS"}
                />
                <input type="hidden" name="jobId" value={job.id} />
                <button className="button button-danger" type="submit">
                  <X size={14} /> Reject
                </button>
              </form>
            ) : null}
          </section>
        </div>
      )}
    </>
  );
}
