import type { Prisma } from "../../generated/prisma/client";
import { candidateSpellSchema, type CandidateSpellData } from "./schemas";
import type { CandidateIssue } from "./monster-data";
import { normalizedMonsterName } from "./monster-data";
import { validateSpellCandidateData } from "./validation";

export function candidateSpellFromFormData(
  formData: FormData,
  fallback: CandidateSpellData,
): CandidateSpellData {
  const string = (name: string, current = "") => {
    const value = formData.get(name);
    return typeof value === "string" ? value.trim() : current;
  };
  const levelValue = Number(string("level", fallback.level === null ? "" : String(fallback.level)));
  return candidateSpellSchema.parse({
    ...fallback,
    name: string("name", fallback.name),
    level: Number.isInteger(levelValue) ? levelValue : null,
    school: string("school", fallback.school ?? "") || null,
    castingTime: string("castingTime", fallback.castingTime),
    range: string("range", fallback.range),
    verbal: formData.get("verbal") === "on",
    somatic: formData.get("somatic") === "on",
    material: formData.get("material") === "on",
    materialDescription: string("materialDescription", fallback.materialDescription ?? "") || null,
    componentSourceText: fallback.componentSourceText,
    duration: string("duration", fallback.duration),
    concentration: formData.get("concentration") === "on",
    ritual: formData.get("ritual") === "on",
    description: string("description", fallback.description),
    higherLevels: string("higherLevels", fallback.higherLevels ?? "") || null,
    classNames: string("classNames", fallback.classNames.join(", "))
      .split(/[,;]/)
      .map((value) => value.trim())
      .filter(Boolean),
  });
}

export function validateSpellCandidate(data: CandidateSpellData): CandidateIssue[] {
  return validateSpellCandidateData(data).issues;
}

export function importableSpellData(
  data: CandidateSpellData,
  sourceReference: string,
): Prisma.SpellUncheckedCreateInput {
  const errors = validateSpellCandidate(data).filter((issue) => issue.severity === "ERROR");
  if (errors.length) throw new Error(errors.map((issue) => issue.message).join(" "));
  return {
    slug: "",
    normalizedName: normalizedMonsterName(data.name),
    name: data.name,
    level: data.level!,
    school: data.school!,
    castingTime: data.castingTime,
    range: data.range,
    verbal: data.verbal,
    somatic: data.somatic,
    material: data.material,
    materialDescription: data.materialDescription,
    componentSourceText: data.componentSourceText,
    duration: data.duration,
    concentration: data.concentration,
    ritual: data.ritual,
    description: data.description,
    higherLevels: data.higherLevels,
    classNames: data.classNames,
    sourceType: "PRIVATE_PDF",
    sourceReference,
  };
}
