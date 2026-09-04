import { validationFromPersisted, type ValidationIssue } from "@/features/pdf-import/validation";

function confidenceFactors(value: unknown): Array<[string, number]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]),
  );
}

function issueTarget(issue: ValidationIssue): string {
  const field = issue.field ?? "validation";
  if (field.startsWith("progression")) return "progression-section";
  if (field.startsWith("subclass")) return "subclasses-section";
  if (field.startsWith("features")) return "class-features-section";
  return field.replaceAll(".", "-");
}

export function ReviewDiagnostics({
  validationIssues,
  validationErrors,
  warnings,
  fieldConfidence,
  sourceDocumentId,
  sourceTarget,
}: {
  validationIssues?: unknown;
  validationErrors: unknown;
  warnings: unknown;
  fieldConfidence: unknown;
  sourceDocumentId?: string;
  sourceTarget?: string;
}) {
  const validation = validationFromPersisted(validationIssues, validationErrors, warnings);
  const factors = confidenceFactors(fieldConfidence);
  const counts = {
    errors: validation.issues.filter((issue) => issue.severity === "ERROR").length,
    warnings: validation.issues.filter((issue) => issue.severity === "WARNING").length,
    info: validation.issues.filter((issue) => issue.severity === "INFO").length,
  };
  return (
    <>
      <div className="validation-summary" aria-label="Validation summary">
        <strong>{validation.valid ? "Valid" : "Invalid"}</strong>
        <span>{counts.errors} errors</span>
        <span>{counts.warnings} warnings</span>
        {counts.info ? <span>{counts.info} info</span> : null}
      </div>
      {validation.issues.length ? (
        <div className="candidate-issues">
          {validation.issues.map((issue, index) => (
            <p
              className={
                issue.severity === "ERROR"
                  ? "form-error"
                  : issue.severity === "WARNING"
                    ? "form-warning"
                    : "form-notice"
              }
              key={`${issue.severity}-${issue.code}-${issue.field ?? "candidate"}-${index}`}
            >
              <a href={`#${issueTarget(issue)}`}>
                <strong>{issue.code}</strong>
                {issue.field ? ` · ${issue.field}` : ""}: {issue.message}
              </a>
              {issue.page && sourceDocumentId ? (
                <>
                  {" "}
                  <a
                    href={`/api/source-documents/${sourceDocumentId}#page=${issue.page}`}
                    target={sourceTarget}
                  >
                    View p. {issue.page}
                  </a>
                </>
              ) : null}
            </p>
          ))}
        </div>
      ) : null}
      {factors.length ? (
        <div className="confidence-row" aria-label="Parsing confidence factors">
          {factors.map(([field, score]) => (
            <span className="badge" key={field}>
              {field} {Math.round(score * 100)}%
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
