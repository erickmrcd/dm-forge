import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ExternalLink, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import { candidateFieldText, mapToText } from "@/features/pdf-import/monster-data";
import { candidateMonsterSchema, type CandidateMonsterData } from "@/features/pdf-import/schemas";
import {
  approveCandidateAction,
  importHighConfidenceAction,
  rejectCandidateAction,
} from "../../../actions";
import { ContentCandidateReview } from "../../../content-review";
import { CharacterOptionReview } from "../../../character-option-review";
import { SpeciesBackgroundReview } from "../../../species-background-review";

const pendingStatuses = new Set(["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"]);

type ReviewIssue = { field: string; message: string; code?: string };

function issueList(value: unknown): ReviewIssue[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is ReviewIssue =>
      typeof item === "object" &&
      item !== null &&
      "field" in item &&
      "message" in item &&
      typeof item.field === "string" &&
      typeof item.message === "string",
  );
}

function groupAbilityIssues(value: ReviewIssue[]): ReviewIssue[] {
  const missing = value.filter((issue) => issue.code === "MISSING_ABILITY");
  if (missing.length < 2) return value;
  return [
    ...value.filter((issue) => issue.code !== "MISSING_ABILITY"),
    {
      field: "Ability scores",
      code: "MISSING_ABILITY_GRID",
      message: `Ability scores could not be reconstructed (${missing.map((issue) => issue.field).join(", ")} missing).`,
    },
  ];
}

function parserTechnicalDetails(value: unknown): Record<string, unknown> | null {
  if (!Array.isArray(value)) return null;
  for (const fragment of value) {
    if (
      fragment &&
      typeof fragment === "object" &&
      "parserDiagnostics" in fragment &&
      fragment.parserDiagnostics &&
      typeof fragment.parserDiagnostics === "object" &&
      !Array.isArray(fragment.parserDiagnostics)
    ) {
      return fragment.parserDiagnostics as Record<string, unknown>;
    }
  }
  return null;
}

function fieldScores(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );
}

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

function EntriesField({
  label,
  name,
  data,
}: {
  label: string;
  name: Parameters<typeof candidateFieldText>[1];
  data: CandidateMonsterData;
}) {
  return (
    <div className="field field-wide">
      <label htmlFor={name}>{label} (one “Name: description” per line)</label>
      <textarea
        className="input"
        id={name}
        name={name}
        defaultValue={candidateFieldText(data, name)}
      />
    </div>
  );
}

export default async function MonsterReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ candidate?: string; error?: string; notice?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const importType = await prisma.importJob.findUnique({ where: { id }, select: { type: true } });
  if (importType && ["CHARACTER_CLASS_PDF", "FEAT_PDF"].includes(importType.type)) {
    return <CharacterOptionReview jobId={id} query={query} />;
  }
  if (importType && ["SPECIES_PDF", "BACKGROUND_PDF"].includes(importType.type)) {
    return <SpeciesBackgroundReview jobId={id} query={query} />;
  }
  if (importType && importType.type !== "MONSTER_PDF") {
    return <ContentCandidateReview jobId={id} query={query} />;
  }
  const job = await prisma.importJob.findUnique({
    where: { id },
    include: {
      sourceDocument: { include: { sourceBook: true } },
      candidates: {
        include: {
          duplicateMonster: { include: { sources: { include: { sourceBook: true } } } },
          importedMonster: true,
        },
        orderBy: [{ sourcePageStart: "asc" }, { createdAt: "asc" }],
      },
    },
  });
  if (!job) notFound();
  const requested = job.candidates.find((candidate) => candidate.id === query.candidate);
  const selected =
    requested ??
    job.candidates.find((candidate) => pendingStatuses.has(candidate.status)) ??
    job.candidates[0];
  const counts = {
    detected: job.candidates.length,
    high: job.candidates.filter((candidate) => candidate.confidenceLevel === "HIGH").length,
    review: job.candidates.filter((candidate) => candidate.status === "NEEDS_REVIEW").length,
    failed: job.candidates.filter((candidate) => candidate.status === "FAILED").length,
    imported: job.candidates.filter((candidate) => candidate.status === "IMPORTED").length,
    skipped: job.candidates.filter((candidate) => candidate.status === "REJECTED").length,
  };
  const bulkEligible = job.candidates.filter(
    (candidate) =>
      candidate.status === "PARSED" &&
      candidate.confidenceLevel === "HIGH" &&
      !candidate.duplicateMonsterId,
  ).length;
  const parsed = selected ? candidateMonsterSchema.safeParse(selected.parsedData) : null;
  const data = parsed?.success ? parsed.data : null;
  const errors = selected ? groupAbilityIssues(issueList(selected.validationErrors)) : [];
  const warnings = selected ? issueList(selected.warnings) : [];
  const scores = selected ? fieldScores(selected.fieldConfidence) : {};
  const technicalDetails = selected ? parserTechnicalDetails(selected.sourceFragments) : null;
  const showTechnicalDetails =
    process.env.NODE_ENV === "development" || process.env.PDF_IMPORT_DEBUG === "true";

  return (
    <>
      <PageHeader
        eyebrow="Compendium · Import · Review"
        title="Monster review"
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
          <strong>{counts.failed}</strong> Failed
        </span>
        <span>
          <strong>{counts.imported}</strong> Imported
        </span>
        <span>
          <strong>{counts.skipped}</strong> Skipped
        </span>
        {bulkEligible ? (
          <form action={importHighConfidenceAction.bind(null, job.id)}>
            <button className="button button-primary" type="submit">
              Import all high-confidence ({bulkEligible})
            </button>
          </form>
        ) : null}
      </div>
      {job.candidates.length ? (
        <nav className="candidate-strip" aria-label="Import candidates">
          {job.candidates.map((candidate, index) => (
            <Link
              className={`candidate-chip${candidate.id === selected?.id ? " active" : ""}`}
              href={`/compendium/import/jobs/${job.id}/review?candidate=${candidate.id}`}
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
        <p className="form-error">
          This candidate contains invalid structured data. Its original text is still preserved in
          private storage.
        </p>
      ) : (
        <div className="review-layout">
          <section className="review-source card">
            <div className="section-heading">
              <h2 className="section-title">
                {selected.sourcePageEnd > selected.sourcePageStart ? "Source pages" : "Source page"}
              </h2>
              <span className="badge">
                {selected.sourcePageEnd > selected.sourcePageStart ? "Pages" : "Page"}{" "}
                {selected.sourcePageStart}
                {selected.sourcePageEnd > selected.sourcePageStart
                  ? `–${selected.sourcePageEnd}`
                  : ""}
              </span>
            </div>
            {job.sourceDocument.deletedAt ? (
              <p className="empty">
                The private PDF has been deleted. Parsed data and imported monsters are preserved.
              </p>
            ) : (
              <>
                <iframe
                  className="source-frame"
                  src={`/api/source-documents/${job.sourceDocument.id}#page=${selected.sourcePageStart}`}
                  title={`Source page ${selected.sourcePageStart}`}
                />
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${job.sourceDocument.id}#page=${selected.sourcePageStart}`}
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
            {showTechnicalDetails && technicalDetails ? (
              <details className="raw-source">
                <summary>Technical details</summary>
                <pre>{JSON.stringify(technicalDetails, null, 2)}</pre>
              </details>
            ) : null}
          </section>
          <section className="review-editor card">
            <div className="section-heading">
              <div>
                <h2 className="section-title">Parsed monster</h2>
                <p className="muted small">
                  Confidence {Math.round(Number(selected.confidence) * 100)}% ·{" "}
                  {selected.confidenceLevel.toLowerCase()} ·{" "}
                  {selected.extractionMethod.toLowerCase()}
                  {selected.continuationConfidence !== null
                    ? ` · continuation ${Math.round(Number(selected.continuationConfidence) * 100)}%`
                    : ""}
                </p>
              </div>
              <span className="badge">
                {job.sourceDocument.sourceBook?.title ?? "Private source"}
              </span>
            </div>
            {errors.length || warnings.length ? (
              <div className="candidate-issues">
                {errors.map((issue, index) => (
                  <p className="form-error" key={`error-${index}`}>
                    <strong>{issue.field}:</strong> {issue.message}
                  </p>
                ))}
                {warnings.map((issue, index) => (
                  <p className="form-warning" key={`warning-${index}`}>
                    <strong>{issue.field}:</strong> {issue.message}
                  </p>
                ))}
              </div>
            ) : null}
            <div className="confidence-row">
              {Object.entries(scores).map(([field, score]) => (
                <span className="badge" key={field}>
                  {field} {Math.round(score * 100)}%
                </span>
              ))}
            </div>
            <form action={approveCandidateAction.bind(null, selected.id)}>
              <div className="form-grid">
                <TextField label="Name" name="name" value={data.name} />
                <TextField label="Size" name="size" value={data.size} />
                <TextField label="Creature type" name="type" value={data.type} />
                <TextField label="Subtype" name="subtype" value={data.subtype} />
                <TextField label="Alignment" name="alignment" value={data.alignment} />
                <TextField
                  label="Armor Class"
                  name="armorClass"
                  value={data.armorClass}
                  type="number"
                />
                <TextField
                  label="AC description"
                  name="armorClassDescription"
                  value={data.armorClassDescription}
                />
                <TextField
                  label="Hit Points"
                  name="hitPoints"
                  value={data.hitPoints}
                  type="number"
                />
                <TextField label="Hit dice" name="hitDice" value={data.hitDice} />
                <TextField label="Speed (display)" name="speed" value={data.speed} />
                <TextField
                  label="Walk speed"
                  name="walkSpeed"
                  value={data.walkSpeed}
                  type="number"
                />
                <TextField label="Fly speed" name="flySpeed" value={data.flySpeed} type="number" />
                <TextField
                  label="Swim speed"
                  name="swimSpeed"
                  value={data.swimSpeed}
                  type="number"
                />
                <TextField
                  label="Climb speed"
                  name="climbSpeed"
                  value={data.climbSpeed}
                  type="number"
                />
                <TextField
                  label="Burrow speed"
                  name="burrowSpeed"
                  value={data.burrowSpeed}
                  type="number"
                />
                <div className="field checkbox-field">
                  <label>
                    <input name="hover" type="checkbox" defaultChecked={data.hover} /> Hover
                  </label>
                </div>
                <TextField label="STR" name="strength" value={data.strength} type="number" />
                <TextField label="DEX" name="dexterity" value={data.dexterity} type="number" />
                <TextField
                  label="CON"
                  name="constitution"
                  value={data.constitution}
                  type="number"
                />
                <TextField
                  label="INT"
                  name="intelligence"
                  value={data.intelligence}
                  type="number"
                />
                <TextField label="WIS" name="wisdom" value={data.wisdom} type="number" />
                <TextField label="CHA" name="charisma" value={data.charisma} type="number" />
                <TextField
                  label="Saving throws"
                  name="savingThrows"
                  value={mapToText(data.savingThrows)}
                />
                <TextField label="Skills" name="skills" value={mapToText(data.skills)} />
                <TextField
                  label="Damage vulnerabilities"
                  name="damageVulnerabilities"
                  value={data.damageVulnerabilities.join(", ")}
                />
                <TextField
                  label="Damage resistances"
                  name="damageResistances"
                  value={data.damageResistances.join(", ")}
                />
                <TextField
                  label="Damage immunities"
                  name="damageImmunities"
                  value={data.damageImmunities.join(", ")}
                />
                <TextField
                  label="Condition immunities"
                  name="conditionImmunities"
                  value={data.conditionImmunities.join(", ")}
                />
                <TextField label="Senses" name="senses" value={data.senses} />
                <TextField
                  label="Passive Perception"
                  name="passivePerception"
                  value={data.passivePerception}
                  type="number"
                />
                <TextField label="Languages" name="languages" value={data.languages} />
                <TextField
                  label="Challenge Rating"
                  name="challengeRating"
                  value={data.challengeRating}
                />
                <TextField
                  label="Experience Points"
                  name="experiencePoints"
                  value={data.experiencePoints}
                  type="number"
                />
                <TextField
                  label="Proficiency Bonus"
                  name="proficiencyBonus"
                  value={data.proficiencyBonus}
                  type="number"
                />
                <EntriesField label="Traits" name="traits" data={data} />
                <EntriesField label="Actions" name="actions" data={data} />
                <EntriesField label="Bonus actions" name="bonusActions" data={data} />
                <EntriesField label="Reactions" name="reactions" data={data} />
                <EntriesField label="Legendary actions" name="legendaryActions" data={data} />
                <EntriesField label="Lair actions" name="lairActions" data={data} />
                <EntriesField label="Regional effects" name="regionalEffects" data={data} />
                <EntriesField label="Spellcasting" name="spellcasting" data={data} />
              </div>
              {selected.duplicateMonster ? (
                <fieldset className="duplicate-card">
                  <legend>Possible duplicate</legend>
                  <p>
                    <strong>Existing:</strong> {selected.duplicateMonster.name} ·{" "}
                    {selected.duplicateMonster.sourceReference ||
                      selected.duplicateMonster.sourceType}
                  </p>
                  <p>
                    <strong>Candidate:</strong> {data.name} · {job.sourceDocument.sourceBook?.title}
                  </p>
                  <label htmlFor="duplicateResolution">Resolution</label>
                  <select
                    className="input"
                    id="duplicateResolution"
                    name="duplicateResolution"
                    defaultValue=""
                    required
                  >
                    <option value="" disabled>
                      Choose…
                    </option>
                    <option value="ADD_SOURCE">Add source to existing monster</option>
                    <option value="KEEP_SEPARATE">Keep separate</option>
                    {selected.duplicateMonster.sourceType !== "SRD_5_1" ? (
                      <option value="REPLACE">Replace existing data</option>
                    ) : null}
                    <option value="SKIP">Skip candidate</option>
                  </select>
                </fieldset>
              ) : null}
              <div className="form-actions">
                {pendingStatuses.has(selected.status) ? (
                  <button className="button button-primary" type="submit">
                    <Check size={14} /> Approve and import
                  </button>
                ) : (
                  <span className="muted small">This candidate has already been resolved.</span>
                )}
              </div>
            </form>
            {pendingStatuses.has(selected.status) ? (
              <form action={rejectCandidateAction.bind(null, selected.id)} className="reject-form">
                <button className="button button-danger" type="submit">
                  <X size={14} /> Reject
                </button>
              </form>
            ) : selected.importedMonster ? (
              <Link
                className="button"
                href={`/compendium/monsters/${selected.importedMonster.slug}`}
              >
                Open imported monster
              </Link>
            ) : null}
          </section>
        </div>
      )}
    </>
  );
}
