type ReviewIssue = {
  field: string;
  message: string;
  code?: string;
};

function issueList(value: unknown): ReviewIssue[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is ReviewIssue =>
          typeof item === "object" &&
          item !== null &&
          "field" in item &&
          typeof item.field === "string" &&
          "message" in item &&
          typeof item.message === "string",
      )
    : [];
}

function confidenceFactors(value: unknown): Array<[string, number]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]),
  );
}

export function ReviewDiagnostics({
  validationErrors,
  warnings,
  fieldConfidence,
}: {
  validationErrors: unknown;
  warnings: unknown;
  fieldConfidence: unknown;
}) {
  const errors = issueList(validationErrors);
  const reviewWarnings = issueList(warnings);
  const factors = confidenceFactors(fieldConfidence);
  return (
    <>
      {errors.length || reviewWarnings.length ? (
        <div className="candidate-issues">
          {errors.map((issue, index) => (
            <p className="form-error" key={`error-${issue.code ?? issue.field}-${index}`}>
              <strong>{issue.field}:</strong> {issue.message}
            </p>
          ))}
          {reviewWarnings.map((issue, index) => (
            <p className="form-warning" key={`warning-${issue.code ?? issue.field}-${index}`}>
              <strong>{issue.field}:</strong> {issue.message}
            </p>
          ))}
        </div>
      ) : null}
      {factors.length ? (
        <div className="confidence-row" aria-label="Confidence factors">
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
