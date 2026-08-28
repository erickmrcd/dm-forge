import {
  candidateBackgroundSchema,
  candidateSpeciesSchema,
  type CandidateBackgroundData,
  type CandidateSpeciesData,
} from "./schemas";

const text = (formData: FormData, key: string, fallback = "") => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : fallback;
};

const nullableText = (formData: FormData, key: string, fallback: string | null) =>
  text(formData, key, fallback ?? "") || null;

const nullableInteger = (formData: FormData, key: string, fallback: number | null) => {
  const value = text(formData, key, fallback === null ? "" : String(fallback));
  if (!value) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
};

const list = (formData: FormData, key: string, fallback: string[]) =>
  text(formData, key, fallback.join(", "))
    .split(/[,;\n]/)
    .map((value) => value.trim())
    .filter(Boolean);

function json<T>(formData: FormData, key: string, fallback: T): T {
  const value = text(formData, key, JSON.stringify(fallback));
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function candidateSpeciesFromFormData(
  formData: FormData,
  fallback: CandidateSpeciesData,
): CandidateSpeciesData {
  if (fallback.candidateKind === "VARIANT") {
    return candidateSpeciesSchema.parse({
      candidateKind: "VARIANT",
      parentSpeciesName: nullableText(formData, "parentSpeciesName", fallback.parentSpeciesName),
      variant: {
        ...fallback.variant,
        name: text(formData, "name", fallback.variant.name),
        variantType: text(formData, "variantType", fallback.variant.variantType),
        sourceEntityTerm: nullableText(
          formData,
          "sourceEntityTerm",
          fallback.variant.sourceEntityTerm,
        ),
        description: nullableText(formData, "description", fallback.variant.description),
        abilityScoreBonuses: json(
          formData,
          "abilityScoreBonusesJson",
          fallback.variant.abilityScoreBonuses,
        ),
        abilityScoreSourceText: nullableText(
          formData,
          "abilityScoreSourceText",
          fallback.variant.abilityScoreSourceText,
        ),
        traits: json(formData, "traitsJson", fallback.variant.traits),
      },
    });
  }
  const rawSize = text(formData, "size", fallback.size ?? "");
  return candidateSpeciesSchema.parse({
    ...fallback,
    name: text(formData, "name", fallback.name),
    description: nullableText(formData, "description", fallback.description),
    sourceEntityTerm: nullableText(formData, "sourceEntityTerm", fallback.sourceEntityTerm),
    size: rawSize || null,
    sizeOptions: json(formData, "sizeOptionsJson", fallback.sizeOptions),
    sizeSourceText: nullableText(formData, "sizeSourceText", fallback.sizeSourceText),
    speed: nullableText(formData, "speed", fallback.speed),
    walkSpeed: nullableInteger(formData, "walkSpeed", fallback.walkSpeed),
    flySpeed: nullableInteger(formData, "flySpeed", fallback.flySpeed),
    swimSpeed: nullableInteger(formData, "swimSpeed", fallback.swimSpeed),
    climbSpeed: nullableInteger(formData, "climbSpeed", fallback.climbSpeed),
    creatureType: nullableText(formData, "creatureType", fallback.creatureType),
    typicalAlignment: nullableText(formData, "typicalAlignment", fallback.typicalAlignment),
    ageDescription: nullableText(formData, "ageDescription", fallback.ageDescription),
    languages: list(formData, "languages", fallback.languages),
    languageChoiceCount: nullableInteger(
      formData,
      "languageChoiceCount",
      fallback.languageChoiceCount,
    ),
    languageChoiceDescription: nullableText(
      formData,
      "languageChoiceDescription",
      fallback.languageChoiceDescription,
    ),
    abilityScoreBonuses: json(formData, "abilityScoreBonusesJson", fallback.abilityScoreBonuses),
    abilityScoreSourceText: nullableText(
      formData,
      "abilityScoreSourceText",
      fallback.abilityScoreSourceText,
    ),
    traits: json(formData, "traitsJson", fallback.traits),
    variants: json(formData, "variantsJson", fallback.variants),
  });
}

export function candidateBackgroundFromFormData(
  formData: FormData,
  fallback: CandidateBackgroundData,
): CandidateBackgroundData {
  return candidateBackgroundSchema.parse({
    name: text(formData, "name", fallback.name),
    description: nullableText(formData, "description", fallback.description),
    skillProficiencies: list(formData, "skillProficiencies", fallback.skillProficiencies),
    toolProficiencies: list(formData, "toolProficiencies", fallback.toolProficiencies),
    languages: list(formData, "languages", fallback.languages),
    languageChoiceCount: nullableInteger(
      formData,
      "languageChoiceCount",
      fallback.languageChoiceCount,
    ),
    languageChoiceDescription: nullableText(
      formData,
      "languageChoiceDescription",
      fallback.languageChoiceDescription,
    ),
    equipmentDescription: nullableText(
      formData,
      "equipmentDescription",
      fallback.equipmentDescription,
    ),
    equipmentEntries: json(formData, "equipmentEntriesJson", fallback.equipmentEntries),
    startingGold: nullableText(formData, "startingGold", fallback.startingGold),
    abilityScoreOptions: json(formData, "abilityScoreOptionsJson", fallback.abilityScoreOptions),
    originFeatText: nullableText(formData, "originFeatText", fallback.originFeatText),
    features: json(formData, "featuresJson", fallback.features),
    characteristicTables: json(formData, "characteristicTablesJson", fallback.characteristicTables),
  });
}
