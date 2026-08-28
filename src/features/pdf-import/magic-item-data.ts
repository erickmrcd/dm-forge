import type { Prisma } from "../../generated/prisma/client";
import { candidateMagicItemSchema, type CandidateMagicItemData } from "./schemas";
import type { CandidateIssue } from "./monster-data";
import { normalizedMonsterName } from "./monster-data";

export function candidateMagicItemFromFormData(
  formData: FormData,
  fallback: CandidateMagicItemData,
): CandidateMagicItemData {
  const string = (name: string, current = "") => {
    const value = formData.get(name);
    return typeof value === "string" ? value.trim() : current;
  };
  return candidateMagicItemSchema.parse({
    name: string("name", fallback.name),
    category: string("category", fallback.category),
    rarity: string("rarity", fallback.rarity),
    requiresAttunement: formData.get("requiresAttunement") === "on",
    attunementRequirements:
      string("attunementRequirements", fallback.attunementRequirements ?? "") || null,
    description: string("description", fallback.description),
  });
}

export function validateMagicItemCandidate(data: CandidateMagicItemData): CandidateIssue[] {
  const issues: CandidateIssue[] = [];
  if (!data.name)
    issues.push({
      severity: "INVALID",
      field: "name",
      code: "REQUIRED",
      message: "Magic item name is required.",
    });
  if (!data.description)
    issues.push({
      severity: "INVALID",
      field: "description",
      code: "REQUIRED",
      message: "Description is required.",
    });
  if (data.category === "OTHER")
    issues.push({
      severity: "WARNING",
      field: "category",
      code: "GENERIC_CATEGORY",
      message: "The category should be reviewed.",
    });
  if (data.rarity === "UNKNOWN")
    issues.push({
      severity: "WARNING",
      field: "rarity",
      code: "UNKNOWN_RARITY",
      message: "The rarity should be reviewed.",
    });
  return issues;
}

export function importableMagicItemData(
  data: CandidateMagicItemData,
  sourceReference: string,
): Prisma.MagicItemUncheckedCreateInput {
  const errors = validateMagicItemCandidate(data).filter((issue) => issue.severity === "INVALID");
  if (errors.length) throw new Error(errors.map((issue) => issue.message).join(" "));
  return {
    slug: "",
    normalizedName: normalizedMonsterName(data.name),
    name: data.name,
    category: data.category,
    rarity: data.rarity,
    requiresAttunement: data.requiresAttunement,
    attunementRequirements: data.attunementRequirements,
    description: data.description,
    sourceType: "PRIVATE_PDF",
    sourceReference,
  };
}
