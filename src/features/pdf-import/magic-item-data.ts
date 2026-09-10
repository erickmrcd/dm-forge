import type { Prisma } from "../../generated/prisma/client";
import { candidateMagicItemSchema, type CandidateMagicItemData } from "./schemas";
import type { CandidateIssue } from "./monster-data";
import { normalizedMonsterName } from "./monster-data";
import { validateMagicItemCandidateData } from "./validation";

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
  return validateMagicItemCandidateData(data).issues;
}

export function importableMagicItemData(
  data: CandidateMagicItemData,
  sourceReference: string,
): Prisma.MagicItemUncheckedCreateInput {
  const errors = validateMagicItemCandidate(data).filter((issue) => issue.severity === "ERROR");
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
