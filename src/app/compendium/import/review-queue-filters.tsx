import Link from "next/link";
import { validationFromPersisted } from "../../../features/pdf-import/validation";

export type ReviewFilter = "all" | "errors" | "warnings" | "high" | "low";

type FilterableCandidate = {
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW";
  validationIssues: unknown;
  validationErrors: unknown;
  warnings: unknown;
};

export function normalizedReviewFilter(value: string | undefined): ReviewFilter {
  return value === "errors" || value === "warnings" || value === "high" || value === "low"
    ? value
    : "all";
}

export function matchesReviewFilter(candidate: FilterableCandidate, filter: ReviewFilter): boolean {
  const validation = validationFromPersisted(
    candidate.validationIssues,
    candidate.validationErrors,
    candidate.warnings,
  );
  if (filter === "errors") return validation.issues.some((issue) => issue.severity === "ERROR");
  if (filter === "warnings") return validation.issues.some((issue) => issue.severity === "WARNING");
  if (filter === "high") return candidate.confidenceLevel === "HIGH";
  if (filter === "low") return candidate.confidenceLevel === "LOW";
  return true;
}

export function reviewPriority(candidate: FilterableCandidate): number {
  const validation = validationFromPersisted(
    candidate.validationIssues,
    candidate.validationErrors,
    candidate.warnings,
  );
  if (validation.issues.some((issue) => issue.severity === "ERROR")) return 0;
  if (validation.issues.some((issue) => issue.severity === "WARNING")) return 1;
  return 2;
}

export function ReviewQueueFilters({ jobId, active }: { jobId: string; active: ReviewFilter }) {
  const filters: Array<{ value: ReviewFilter; label: string }> = [
    { value: "all", label: "All" },
    { value: "errors", label: "Errors" },
    { value: "warnings", label: "Warnings" },
    { value: "high", label: "High confidence" },
    { value: "low", label: "Low confidence" },
  ];
  return (
    <nav className="review-filters" aria-label="Filter review queue">
      {filters.map((filter) => (
        <Link
          className={`button button-quiet${active === filter.value ? " active" : ""}`}
          href={`/compendium/import/jobs/${jobId}/review?filter=${filter.value}`}
          key={filter.value}
        >
          {filter.label}
        </Link>
      ))}
    </nav>
  );
}
