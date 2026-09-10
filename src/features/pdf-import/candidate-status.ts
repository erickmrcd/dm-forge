export type WorkerCandidateStatus = "PARSED" | "NEEDS_REVIEW" | "FAILED";

export function relevantHierarchyDuplicateId(
  kind: "CLASS" | "SUBCLASS" | "SPECIES" | "VARIANT",
  rootDuplicateId: string | undefined,
  childDuplicateId: string | undefined,
): string | undefined {
  return kind === "CLASS" || kind === "SPECIES" ? rootDuplicateId : childDuplicateId;
}

export function uniqueDuplicateId(ids: string[]): string | undefined {
  return ids.length === 1 ? ids[0] : undefined;
}

export function persistedCandidateStatus(
  workerStatus: WorkerCandidateStatus,
  needsReview: boolean,
): WorkerCandidateStatus {
  if (workerStatus === "FAILED") return "FAILED";
  return needsReview ? "NEEDS_REVIEW" : workerStatus;
}
