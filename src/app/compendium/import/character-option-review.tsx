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
} from "./actions";

const pending = new Set(["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"]);

function issueList(value: unknown): Array<{ field: string; message: string }> {
  return Array.isArray(value)
    ? value.filter(
        (item): item is { field: string; message: string } =>
          typeof item === "object" &&
          item !== null &&
          "field" in item &&
          typeof item.field === "string" &&
          "message" in item &&
          typeof item.message === "string",
      )
    : [];
}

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
}: {
  features: Array<{
    name: string;
    level: number | null;
    description: string;
    pageStart: number | null;
    pageEnd: number | null;
  }>;
}) {
  return (
    <div className="field field-wide">
      <label>Features</label>
      <div className="hierarchy-list">
        {features.map((feature, index) => (
          <fieldset className="nested-card" key={`${feature.name}-${index}`}>
            <legend>
              Feature {index + 1} · source p. {feature.pageStart ?? "?"}
              {feature.pageEnd && feature.pageEnd !== feature.pageStart
                ? `–${feature.pageEnd}`
                : ""}
            </legend>
            <div className="form-grid">
              <Field label="Name" name={`feature.${index}.name`} value={feature.name} />
              <Field
                label="Level"
                name={`feature.${index}.level`}
                value={feature.level}
                type="number"
              />
              <div className="field field-wide">
                <label htmlFor={`feature.${index}.description`}>Description</label>
                <textarea
                  className="input"
                  id={`feature.${index}.description`}
                  name={`feature.${index}.description`}
                  defaultValue={feature.description}
                />
              </div>
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  );
}

function ClassEditor({
  data,
  parentClasses,
  defaultParentClassId,
}: {
  data: CandidateClassData;
  parentClasses: Array<{ id: string; name: string }>;
  defaultParentClassId?: string;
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
        <FeatureEditor features={data.subclass.features} />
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
      <div className="field field-wide">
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
                <tr key={row.level}>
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
                  <td>{Math.round(row.tableConfidence * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <FeatureEditor features={data.features} />
      <div className="field field-wide">
        <label htmlFor="subclassesJson">Detected subclasses (structured JSON)</label>
        <textarea
          className="input json-editor"
          id="subclassesJson"
          name="subclassesJson"
          defaultValue={JSON.stringify(data.subclasses, null, 2)}
        />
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
  query: { candidate?: string; error?: string; notice?: string };
}) {
  const base = await prisma.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  if (!base) return <p className="empty">Import job not found.</p>;
  const isClass = base.type === "CHARACTER_CLASS_PDF";
  const raw = isClass
    ? await prisma.classImportCandidate.findMany({
        where: { importJobId: jobId },
        include: {
          duplicateClass: true,
          duplicateSubclass: true,
          matchedParentClass: true,
          importedClass: true,
          importedSubclass: true,
        },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      })
    : await prisma.featImportCandidate.findMany({
        where: { importJobId: jobId },
        include: { duplicateFeat: true, importedFeat: true },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      });
  const candidates = raw.map((candidate) => ({
    ...candidate,
    duplicate:
      "duplicateClass" in candidate
        ? (candidate.duplicateClass ?? candidate.duplicateSubclass)
        : candidate.duplicateFeat,
  }));
  const selected =
    candidates.find((item) => item.id === query.candidate) ??
    candidates.find((item) => pending.has(item.status)) ??
    candidates[0];
  const parsed = selected
    ? isClass
      ? candidateClassSchema.safeParse(selected.parsedData)
      : candidateFeatSchema.safeParse(selected.parsedData)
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
    ? candidates.filter(
        (item) => item.status === "PARSED" && item.confidenceLevel === "HIGH" && !item.duplicate,
      ).length
    : 0;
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
      <nav className="candidate-strip" aria-label="Import candidates">
        {candidates.map((candidate, index) => (
          <Link
            className={`candidate-chip${candidate.id === selected?.id ? " active" : ""}`}
            href={`/compendium/import/jobs/${jobId}/review?candidate=${candidate.id}`}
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
            {[...issueList(selected.validationErrors), ...issueList(selected.warnings)].map(
              (issue, index) => (
                <p className="form-warning" key={`${issue.field}-${index}`}>
                  <strong>{issue.field}:</strong> {issue.message}
                </p>
              ),
            )}
            <form action={approveContentCandidateAction.bind(null, selected.id)}>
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
                />
              ) : (
                <FeatEditor data={data as CandidateFeatData} />
              )}
              {selected.duplicate ? (
                <fieldset className="duplicate-card">
                  <legend>Possible existing {isClass ? "entry" : "feat"}</legend>
                  <p>
                    <strong>{selected.duplicate.name}</strong>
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
                  <button className="button button-primary" type="submit">
                    <Check size={14} /> Approve and import
                  </button>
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
