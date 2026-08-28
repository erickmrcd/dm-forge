import type { Prisma } from "../../generated/prisma/client";
import { candidateSpellSchema, type CandidateSpellData } from "./schemas";
import type { CandidateIssue } from "./monster-data";
import { normalizedMonsterName } from "./monster-data";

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
  const issues: CandidateIssue[] = [];
  const add = (
    severity: CandidateIssue["severity"],
    field: string,
    code: string,
    message: string,
  ) => issues.push({ severity, field, code, message });
  if (!data.name) add("INVALID", "name", "REQUIRED", "Spell name is required.");
  if (data.level === null || data.level < 0 || data.level > 9)
    add("INVALID", "level", "INVALID_LEVEL", "Spell level must be between 0 and 9.");
  if (!data.school) add("INVALID", "school", "UNKNOWN_SCHOOL", "Choose a valid spell school.");
  for (const [field, value] of [
    ["castingTime", data.castingTime],
    ["range", data.range],
    ["duration", data.duration],
    ["description", data.description],
  ] as const) {
    if (!value) add("INVALID", field, "REQUIRED", `${field} is required.`);
  }
  if (!data.verbal && !data.somatic && !data.material)
    add("WARNING", "components", "NO_COMPONENTS", "No components are selected.");
  if (data.material && !data.materialDescription)
    add("WARNING", "materialDescription", "MATERIAL_TEXT_MISSING", "Material text is missing.");
  return issues;
}

export function importableSpellData(
  data: CandidateSpellData,
  sourceReference: string,
): Prisma.SpellUncheckedCreateInput {
  const errors = validateSpellCandidate(data).filter((issue) => issue.severity === "INVALID");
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
