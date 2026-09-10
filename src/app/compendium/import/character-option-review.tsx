import Link from "next/link";
import { Check, ExternalLink, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import {
  candidateClassSchema,
  candidateFeatSchema,
  type CandidateClassData,
  type CandidateFeatData,
} from "@/features/pdf-import/schemas";
import {
  approveContentCandidateAction,
  importHighConfidenceFeatAction,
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

function Field({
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

function FeatureEditor({
  features,
  sourceDocumentId,
  sourceTarget,
  namePrefix = "feature",
  label = "Features",
  sectionId = "class-features-section",
}: {
  features: Array<{
    name: string;
    level: number | null;
    description: string;
    pageStart: number | null;
    pageEnd: number | null;
    excluded?: boolean;
  }>;
  sourceDocumentId: string;
  sourceTarget: string;
  namePrefix?: string;
  label?: string;
  sectionId?: string;
}) {
  return (
    <div className="field field-wide" id={sectionId}>
      <label>{label}</label>
      <div className="hierarchy-list">
        {features.map((feature, index) => {
          const featureName = `${namePrefix}.${index}`;
          return (
            <fieldset className="nested-card" key={`${feature.name}-${index}`}>
              <legend>
                Feature {index + 1} · source p. {feature.pageStart ?? "?"}
                {feature.pageEnd && feature.pageEnd !== feature.pageStart
                  ? `–${feature.pageEnd}`
                  : ""}
                {feature.pageStart ? (
                  <a
                    className="source-jump"
                    href={`/api/source-documents/${sourceDocumentId}#page=${feature.pageStart}`}
                    target={sourceTarget}
                  >
                    View source
                  </a>
                ) : null}
              </legend>
              <div className="form-grid">
                <Field label="Name" name={`${featureName}.name`} value={feature.name} />
                <Field
                  label="Level"
                  name={`${featureName}.level`}
                  value={feature.level}
                  type="number"
                />
                <div className="field field-wide">
                  <label htmlFor={`${featureName}.description`}>Description</label>
                  <textarea
                    className="input"
                    id={`${featureName}.description`}
                    name={`${featureName}.description`}
                    defaultValue={feature.description}
                  />
                </div>
                <label className="field field-wide checkbox-field">
                  <input
                    type="checkbox"
                    name={`${featureName}.excluded`}
                    defaultChecked={feature.excluded}
                  />
                  Exclude from import
                </label>
              </div>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}

function ClassEditor({
  data,
  parentClasses,
  defaultParentClassId,
  sourceDocumentId,
  sourceTarget,
}: {
  data: CandidateClassData;
  parentClasses: Array<{ id: string; name: string }>;
  defaultParentClassId?: string;
  sourceDocumentId: string;
  sourceTarget: string;
}) {
  if (data.candidateKind === "SUBCLASS") {
    return (
      <div className="form-grid">
        <Field label="Subclass name" name="name" value={data.subclass.name} />
        <Field label="Detected parent" name="parentClassName" value={data.parentClassName} />
        <div className="field field-wide">
          <label htmlFor="parentClassId">Parent class</label>
          <select
            className="input"
            id="parentClassId"
            name="parentClassId"
            defaultValue={defaultParentClassId ?? ""}
            required
          >
            <option value="" disabled>
              Select parent class…
            </option>
            {parentClasses.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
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
            defaultValue={data.subclass.description ?? ""}
          />
        </div>
        <FeatureEditor
          features={data.subclass.features}
          sourceDocumentId={sourceDocumentId}
          sourceTarget={sourceTarget}
        />
      </div>
    );
  }
  return (
    <div className="form-grid">
      <Field label="Class name" name="name" value={data.name} />
      <Field label="Hit Die" name="hitDie" value={data.hitDie} type="number" />
      <Field
        label="Primary abilities"
        name="primaryAbilities"
        value={data.primaryAbilities.join(", ")}
      />
      <Field
        label="Saving throws"
        name="savingThrowProficiencies"
        value={data.savingThrowProficiencies.join(", ")}
      />
      <Field
        label="Armor proficiencies"
        name="armorProficiencies"
        value={data.armorProficiencies.join(", ")}
      />
      <Field
        label="Weapon proficiencies"
        name="weaponProficiencies"
        value={data.weaponProficiencies.join(", ")}
      />
      <Field
        label="Tool proficiencies"
        name="toolProficiencies"
        value={data.toolProficiencies.join(", ")}
      />
      <div className="field field-wide" id="progression-section">
        <label htmlFor="description">Description</label>
        <textarea
          className="input"
          id="description"
          name="description"
          defaultValue={data.description ?? ""}
        />
      </div>
      <div className="field field-wide">
        <label>Progression rows</label>
        <div className="table-wrap progression-editor">
          <table className="data-table">
            <thead>
              <tr>
                <th>Level</th>
                <th>PB</th>
                <th>Features</th>
                <th>Custom progression (JSON)</th>
                <th>Confidence</th>
              </tr>
            </thead>
            <tbody>
              {data.progression.map((row, index) => (
                <tr key={`${row.level}-${index}`}>
                  <td>
                    <input
                      className="input compact-input"
                      type="number"
                      name={`progression.${index}.level`}
                      defaultValue={row.level}
                    />
                  </td>
                  <td>
                    <input
                      className="input compact-input"
                      type="number"
                      name={`progression.${index}.proficiencyBonus`}
                      defaultValue={row.proficiencyBonus ?? ""}
                    />
                  </td>
                  <td>
                    <input
                      className="input"
                      name={`progression.${index}.featureNames`}
                      defaultValue={row.featureNames.join(", ")}
                    />
                  </td>
                  <td>
                    <textarea
                      className="input json-input"
                      name={`progression.${index}.progressionData`}
                      defaultValue={JSON.stringify(row.progressionData)}
                    />
                  </td>
                  <td>
                    {Math.round(row.tableConfidence * 100)}%
                    {row.sourcePage ? (
                      <a
                        className="source-jump"
                        href={`/api/source-documents/${sourceDocumentId}#page=${row.sourcePage}`}
                        target={sourceTarget}
                      >
                        p. {row.sourcePage}
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <FeatureEditor
        features={data.features}
        sourceDocumentId={sourceDocumentId}
        sourceTarget={sourceTarget}
      />
      <div className="field field-wide" id="subclasses-section">
        <label>Detected subclasses</label>
        <input
          type="hidden"
          id="subclassesJson"
          name="subclassesJson"
          defaultValue={JSON.stringify(data.subclasses, null, 2)}
        />
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Subclass</th>
                <th>Pages</th>
                <th>Features</th>
                <th>Exclude</th>
              </tr>
            </thead>
            <tbody>
              {data.subclasses.map((subclass, subclassIndex) => (
                <tr key={`${subclass.name}-summary-${subclassIndex}`}>
                  <td>{subclass.name || `Subclass ${subclassIndex + 1}`}</td>
                  <td>
                    <a
                      className="source-jump"
                      href={`/api/source-documents/${sourceDocumentId}#page=${subclass.pageStart}`}
                      target={sourceTarget}
                    >
                      {subclass.pageStart}
                      {subclass.pageEnd !== subclass.pageStart ? `–${subclass.pageEnd}` : ""}
                    </a>
                  </td>
                  <td>{subclass.features.length}</td>
                  <td>
                    <input
                      aria-label={`Exclude ${subclass.name || `subclass ${subclassIndex + 1}`}`}
                      type="checkbox"
                      name={`subclass.${subclassIndex}.excluded`}
                      defaultChecked={subclass.excluded}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="hierarchy-list">
          {data.subclasses.map((subclass, subclassIndex) => (
            <details className="nested-card" key={`${subclass.name}-${subclassIndex}`} open>
              <summary>
                {subclass.name || `Subclass ${subclassIndex + 1}`} · {subclass.features.length}{" "}
                features · pp. {subclass.pageStart}–{subclass.pageEnd}
              </summary>
              <a
                className="source-jump"
                href={`/api/source-documents/${sourceDocumentId}#page=${subclass.pageStart}`}
                target={sourceTarget}
              >
                View subclass source
              </a>
              <div className="form-grid">
                <Field
                  label="Subclass name"
                  name={`subclass.${subclassIndex}.name`}
                  value={subclass.name}
                />
                <div className="field field-wide">
                  <label htmlFor={`subclass.${subclassIndex}.description`}>Description</label>
                  <textarea
                    className="input"
                    id={`subclass.${subclassIndex}.description`}
                    name={`subclass.${subclassIndex}.description`}
                    defaultValue={subclass.description ?? ""}
                  />
                </div>
                <FeatureEditor
                  features={subclass.features}
                  sourceDocumentId={sourceDocumentId}
                  sourceTarget={sourceTarget}
                  namePrefix={`subclass.${subclassIndex}.feature`}
                  label="Subclass features"
                  sectionId={`subclass-${subclassIndex}-features`}
                />
              </div>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}

function FeatEditor({ data }: { data: CandidateFeatData }) {
  return (
    <div className="form-grid">
      <Field label="Name" name="name" value={data.name} />
      <Field label="Prerequisite" name="prerequisiteText" value={data.prerequisiteText} />
      <div className="field">
        <label htmlFor="repeatable">Repeatable</label>
        <select
          className="input"
          id="repeatable"
          name="repeatable"
          defaultValue={data.repeatable === null ? "" : String(data.repeatable)}
        >
          <option value="">Unknown / not stated</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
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
    </div>
  );
}

export async function CharacterOptionReview({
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
  if (!base) return <p className="empty">Import job not found.</p>;
  const isClass = base.type === "CHARACTER_CLASS_PDF";
  const candidates = isClass
    ? await prisma.classImportCandidate.findMany({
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
          duplicateClassId: true,
          duplicateSubclassId: true,
        },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      })
    : await prisma.featImportCandidate.findMany({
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
          duplicateFeatId: true,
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
    ? isClass
      ? await prisma.classImportCandidate.findUnique({
          where: { id: selectedSummary.id },
          include: {
            duplicateClass: true,
            duplicateSubclass: true,
            matchedParentClass: true,
            importedClass: true,
            importedSubclass: true,
          },
        })
      : await prisma.featImportCandidate.findUnique({
          where: { id: selectedSummary.id },
          include: { duplicateFeat: true, importedFeat: true },
        })
    : null;
  const selected = rawSelected
    ? {
        ...rawSelected,
        duplicate:
          "duplicateClass" in rawSelected
            ? (rawSelected.duplicateClass ?? rawSelected.duplicateSubclass)
            : rawSelected.duplicateFeat,
      }
    : null;
  const parsed = selected
    ? isClass
      ? candidateClassSchema.safeParse(selected.reviewedData ?? selected.parsedData)
      : candidateFeatSchema.safeParse(selected.reviewedData ?? selected.parsedData)
    : null;
  const data = parsed?.success ? parsed.data : null;
  const parentClasses =
    isClass && base.sourceDocument.sourceBook
      ? await prisma.characterClass.findMany({
          where: { ruleset: base.sourceDocument.sourceBook.ruleset },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : [];
  const highEligible = !isClass
    ? candidates.filter((item) =>
        isBulkImportable({
          confidenceLevel: item.confidenceLevel,
          status: item.status,
          hasDuplicate: "duplicateFeatId" in item && Boolean(item.duplicateFeatId),
          validation: validationFromPersisted(
            item.validationIssues,
            item.validationErrors,
            item.warnings,
          ),
        }),
      ).length
    : 0;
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
        title={isClass ? "Class / subclass review" : "Feat review"}
        description={`${base.sourceDocument.sourceBook?.title ?? base.sourceDocument.title} · ${candidates.length} detected`}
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
          <strong>{candidates.filter((item) => item.status === "NEEDS_REVIEW").length}</strong>{" "}
          Needs review
        </span>
        <span>
          <strong>{candidates.filter((item) => item.status === "IMPORTED").length}</strong> Imported
        </span>
        {highEligible ? (
          <form action={importHighConfidenceFeatAction.bind(null, jobId)}>
            <button className="button button-primary" type="submit">
              Import all valid ({highEligible})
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
          The candidate data is invalid, but its raw source is preserved.
        </p>
      ) : (
        <div className="review-layout">
          <section className="review-source card">
            <div className="section-heading">
              <h2 className="section-title">Source</h2>
              <span className="badge">
                p. {selected.sourcePageStart}
                {selected.sourcePageEnd > selected.sourcePageStart
                  ? `–${selected.sourcePageEnd}`
                  : ""}
              </span>
            </div>
            {!base.sourceDocument.deletedAt ? (
              <>
                <iframe
                  className="source-frame"
                  src={`/api/source-documents/${base.sourceDocument.id}#page=${selected.sourcePageStart}`}
                  name={`source-viewer-${selected.id}`}
                  loading="lazy"
                  title="Source pages"
                />
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${base.sourceDocument.id}#page=${selected.sourcePageStart}`}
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
                  {isClass && "candidateKind" in data ? data.candidateKind : "FEAT"}
                </h2>
                <p className="muted small">
                  Confidence {Math.round(Number(selected.confidence) * 100)}% ·{" "}
                  {selected.extractionMethod.toLowerCase()}
                </p>
              </div>
              <span className="badge">{base.sourceDocument.sourceBook?.title}</span>
            </div>
            <ReviewDiagnostics
              validationIssues={selected.validationIssues}
              validationErrors={selected.validationErrors}
              warnings={selected.warnings}
              fieldConfidence={selected.fieldConfidence}
              sourceDocumentId={base.sourceDocument.id}
              sourceTarget={`source-viewer-${selected.id}`}
            />
            {isClass && "candidateKind" in data ? (
              <div className="import-preview">
                <strong>Will import</strong>
                {data.candidateKind === "CLASS" ? (
                  <span>
                    1 Class · {data.progression.length} progression levels ·{" "}
                    {data.features.filter((feature) => !feature.excluded).length} class features ·{" "}
                    {data.subclasses.filter((subclass) => !subclass.excluded).length} subclasses ·{" "}
                    {data.subclasses
                      .filter((subclass) => !subclass.excluded)
                      .reduce(
                        (total, subclass) =>
                          total + subclass.features.filter((feature) => !feature.excluded).length,
                        0,
                      )}{" "}
                    subclass features
                  </span>
                ) : (
                  <span>
                    1 Subclass ·{" "}
                    {data.subclass.features.filter((feature) => !feature.excluded).length} features
                  </span>
                )}
              </div>
            ) : null}
            {/* Remount uncontrolled fields when the reviewer selects another candidate. */}
            <form
              action={approveContentCandidateAction.bind(null, selected.id)}
              key={selected.id}
            >
              <input
                type="hidden"
                name="contentType"
                value={isClass ? "CHARACTER_CLASSES" : "FEATS"}
              />
              <input type="hidden" name="jobId" value={jobId} />
              {isClass ? (
                <ClassEditor
                  data={data as CandidateClassData}
                  parentClasses={parentClasses}
                  defaultParentClassId={
                    selected && "matchedParentClassId" in selected
                      ? (selected.matchedParentClassId ?? undefined)
                      : undefined
                  }
                  sourceDocumentId={base.sourceDocument.id}
                  sourceTarget={`source-viewer-${selected.id}`}
                />
              ) : (
                <FeatEditor data={data as CandidateFeatData} />
              )}
              {selected.duplicate ? (
                <fieldset className="duplicate-card">
                  <legend>Possible existing {isClass ? "entry" : "feat"}</legend>
                  <p>
                    Existing: <strong>{selected.duplicate.name}</strong> ·{" "}
                    {selected.duplicate.sourceReference || selected.duplicate.sourceType} ·{" "}
                    {selected.duplicate.ruleset} ·{" "}
                    {"hitDie" in selected.duplicate
                      ? `d${selected.duplicate.hitDie} Hit Die`
                      : "prerequisiteText" in selected.duplicate
                        ? selected.duplicate.prerequisiteText || "no prerequisite"
                        : "subclass entry"}
                  </p>
                  <p>
                    Candidate source: {base.sourceDocument.sourceBook?.title} ·{" "}
                    {base.sourceDocument.sourceBook?.ruleset}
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
                  value={isClass ? "CHARACTER_CLASSES" : "FEATS"}
                />
                <input type="hidden" name="jobId" value={jobId} />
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
