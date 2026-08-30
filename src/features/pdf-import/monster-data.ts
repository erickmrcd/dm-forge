import type { Prisma } from "../../generated/prisma/client";
import { parseChallengeRating, slugify } from "../../domain/monster";
import { entriesToText, parseNamedEntries, splitList } from "../../lib/format";
import { candidateMonsterSchema, type CandidateMonsterData } from "./schemas";

export type CandidateIssue = {
  severity: "INVALID" | "WARNING";
  field: string;
  code: string;
  message: string;
};

const abilityFields = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

const integerFields = [
  "armorClass",
  "hitPoints",
  "walkSpeed",
  "flySpeed",
  "swimSpeed",
  "climbSpeed",
  "burrowSpeed",
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
  "passivePerception",
  "experiencePoints",
  "proficiencyBonus",
] as const;

const entryFields = [
  "traits",
  "actions",
  "bonusActions",
  "reactions",
  "legendaryActions",
  "lairActions",
  "regionalEffects",
  "spellcasting",
] as const;

const listFields = [
  "damageVulnerabilities",
  "damageResistances",
  "damageImmunities",
  "conditionImmunities",
] as const;

function nullableInteger(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function parseMap(value: FormDataEntryValue | null): Record<string, string> {
  if (typeof value !== "string") return {};
  return Object.fromEntries(
    value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf(":");
        return separator === -1
          ? [part, ""]
          : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
      }),
  );
}

export function normalizedMonsterName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function candidateFromFormData(
  formData: FormData,
  fallback: CandidateMonsterData,
): CandidateMonsterData {
  const data: Record<string, unknown> = { ...fallback };
  for (const field of [
    "name",
    "size",
    "type",
    "alignment",
    "hitDice",
    "speed",
    "senses",
    "languages",
    "challengeRating",
  ] as const) {
    const value = formData.get(field);
    data[field] = typeof value === "string" ? value.trim() : fallback[field];
  }
  const subtype = formData.get("subtype");
  data.subtype = typeof subtype === "string" && subtype.trim() ? subtype.trim() : null;
  const armorClassDescription = formData.get("armorClassDescription");
  data.armorClassDescription =
    typeof armorClassDescription === "string" && armorClassDescription.trim()
      ? armorClassDescription.trim()
      : null;
  for (const field of integerFields) data[field] = nullableInteger(formData.get(field));
  data.hover = formData.get("hover") === "on";
  data.challengeRatingValue = (() => {
    try {
      return parseChallengeRating(String(data.challengeRating ?? ""));
    } catch {
      return null;
    }
  })();
  data.savingThrows = parseMap(formData.get("savingThrows"));
  data.skills = parseMap(formData.get("skills"));
  for (const field of listFields) {
    const value = formData.get(field);
    data[field] = splitList(typeof value === "string" ? value : "");
  }
  for (const field of entryFields) {
    const value = formData.get(field);
    data[field] = parseNamedEntries(typeof value === "string" ? value : "").filter(
      (entry) => entry.name && entry.description,
    );
  }
  return candidateMonsterSchema.parse(data);
}

export function mapToText(value: Record<string, string>): string {
  return Object.entries(value)
    .map(([key, item]) => `${key}: ${item}`)
    .join(", ");
}

export function candidateFieldText(
  data: CandidateMonsterData,
  field: (typeof entryFields)[number],
) {
  return entriesToText(data[field]);
}

export function validateCandidate(data: CandidateMonsterData): CandidateIssue[] {
  const issues: CandidateIssue[] = [];
  const add = (
    severity: CandidateIssue["severity"],
    field: string,
    code: string,
    message: string,
  ) => issues.push({ severity, field, code, message });

  for (const field of ["name", "size", "type", "alignment", "speed"] as const) {
    if (!data[field]) add("INVALID", field, "REQUIRED", `${field} is required.`);
  }
  for (const field of abilityFields) {
    const score = data[field];
    if (score === null) add("INVALID", field, "MISSING_ABILITY", `${field} was not detected.`);
    else if (score < 1 || score > 30)
      add(
        "WARNING",
        field,
        "ABILITY_OUT_OF_RANGE",
        `${field} is outside the expected 1-30 range and should be reviewed.`,
      );
  }
  if (data.armorClass === null || data.armorClass <= 0)
    add("INVALID", "armorClass", "INVALID_AC", "Armor Class must be positive.");
  else if (data.armorClass < 5 || data.armorClass > 30)
    add("WARNING", "armorClass", "UNUSUAL_AC", `Armor Class ${data.armorClass} is unusual.`);
  if (data.hitPoints === null || data.hitPoints <= 0)
    add("INVALID", "hitPoints", "INVALID_HP", "Hit Points must be positive.");
  else if (data.hitPoints > 1000)
    add("WARNING", "hitPoints", "UNUSUAL_HP", `Hit Points ${data.hitPoints} is unusual.`);

  if (!/^\d+d\d+(?:\s*[+-]\s*\d+)?$/i.test(data.hitDice.trim())) {
    const suspect = /(?:^|\W)l+d\d|d[BIl](?:\W|$)/i.test(data.hitDice);
    add(
      suspect ? "WARNING" : "INVALID",
      "hitDice",
      suspect ? "SUSPECT_OCR_DICE" : "INVALID_DICE",
      `The dice expression looks ${suspect ? "like a possible OCR error" : "invalid"}: ${data.hitDice || "(missing)"}.`,
    );
  }
  const validCr = new Set([
    "0",
    "1/8",
    "1/4",
    "1/2",
    ...Array.from({ length: 30 }, (_, i) => String(i + 1)),
  ]);
  if (!validCr.has(data.challengeRating))
    add(
      "INVALID",
      "challengeRating",
      "INVALID_CR",
      "Challenge Rating must be 0, a supported fraction, or 1–30.",
    );
  if (!data.actions.length) add("WARNING", "actions", "NO_ACTIONS", "No actions were detected.");
  return issues;
}

export function importableMonsterData(
  data: CandidateMonsterData,
  sourceReference: string,
): Prisma.MonsterUncheckedCreateInput {
  const issues = validateCandidate(data).filter((issue) => issue.severity === "INVALID");
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join(" "));
  return {
    slug: slugify(data.name) || "monster",
    normalizedName: normalizedMonsterName(data.name),
    name: data.name,
    size: data.size,
    type: data.type,
    subtype: data.subtype,
    alignment: data.alignment,
    armorClass: data.armorClass!,
    armorClassDescription: data.armorClassDescription,
    hitPoints: data.hitPoints!,
    hitDice: data.hitDice,
    speed: data.speed,
    walkSpeed: data.walkSpeed,
    flySpeed: data.flySpeed,
    swimSpeed: data.swimSpeed,
    climbSpeed: data.climbSpeed,
    burrowSpeed: data.burrowSpeed,
    hover: data.hover,
    strength: data.strength!,
    dexterity: data.dexterity!,
    constitution: data.constitution!,
    intelligence: data.intelligence!,
    wisdom: data.wisdom!,
    charisma: data.charisma!,
    savingThrows: data.savingThrows,
    skills: data.skills,
    damageVulnerabilities: data.damageVulnerabilities,
    damageResistances: data.damageResistances,
    damageImmunities: data.damageImmunities,
    conditionImmunities: data.conditionImmunities,
    senses: data.senses,
    passivePerception: data.passivePerception,
    languages: data.languages,
    challengeRating: data.challengeRating,
    challengeRatingValue: data.challengeRatingValue!,
    experiencePoints: data.experiencePoints,
    proficiencyBonus: data.proficiencyBonus,
    traits: data.traits,
    actions: data.actions,
    bonusActions: data.bonusActions,
    reactions: data.reactions,
    legendaryActions: data.legendaryActions,
    lairActions: data.lairActions,
    regionalEffects: data.regionalEffects,
    spellcasting: data.spellcasting,
    sourceType: "PRIVATE_PDF",
    sourceReference,
    notes: "",
  };
}
