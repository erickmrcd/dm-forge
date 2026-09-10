import type {
  CandidateBackgroundData,
  CandidateClassData,
  CandidateFeatData,
  CandidateMagicItemData,
  CandidateMonsterData,
  CandidateSpeciesData,
  CandidateSpellData,
} from "./schemas";

export type ValidationSeverity = "INFO" | "WARNING" | "ERROR";

export type ValidationIssue = {
  code: string;
  severity: ValidationSeverity;
  field?: string;
  message: string;
  page?: number;
  relatedEntityId?: string;
};

export type ValidationResult = {
  valid: boolean;
  issues: ValidationIssue[];
};

export type CandidateContentType =
  "MONSTERS" | "SPELLS" | "MAGIC_ITEMS" | "CHARACTER_CLASSES" | "FEATS" | "SPECIES" | "BACKGROUNDS";

export type ValidationContext = {
  ruleset?: "DND_5E_2014" | "DND_5E_2024" | "OTHER";
  privateImport?: boolean;
  sourceBookId?: string | null;
  sourceDocumentId?: string | null;
  sourcePageStart?: number;
  sourcePageEnd?: number;
  sourcePageCount?: number | null;
  duplicate?: boolean;
  parentEntityResolved?: boolean;
};

export type BulkCandidateState = {
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW";
  status: string;
  hasDuplicate: boolean;
  validation: ValidationResult;
};

const abilityFields = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

const expectedProficiencyBonus = (level: number) => 2 + Math.floor((level - 1) / 4);

const result = (issues: ValidationIssue[]): ValidationResult => ({
  valid: !issues.some((issue) => issue.severity === "ERROR"),
  issues,
});

const add = (
  issues: ValidationIssue[],
  severity: ValidationSeverity,
  code: string,
  field: string | undefined,
  message: string,
  details: Pick<ValidationIssue, "page" | "relatedEntityId"> = {},
) => issues.push({ severity, code, field, message, ...details });

export function normalizeValidationName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isSubclassProgressionPlaceholder(value: string): boolean {
  const normalized = normalizeValidationName(value);
  return (
    /\b(feature|trait|rasgo)\b/.test(normalized) &&
    /\b(subclass|archetype|path|circle|tradition|domain|oath|subclase|arquetipo|senda|circulo|tradicion|dominio|juramento)\b/.test(
      normalized,
    )
  );
}

function progressionFeatureReferencesDescription(
  value: string,
  describedNames: Set<string>,
): boolean {
  const match = value.match(/^(?:mejoras? de|improvements? to|improved)\s+(.+)$/);
  if (!match) return false;
  const baseName = match[1]?.trim() ?? "";
  return baseName.length >= 5 && [...describedNames].some((name) => name.includes(baseName));
}

function commonIssues(context: ValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (context.privateImport && (!context.sourceBookId || !context.sourceDocumentId)) {
    add(
      issues,
      "ERROR",
      "SOURCE_MISSING",
      "sourceDocument",
      "Private imports require both a source book and a source document.",
    );
  }
  if (context.privateImport && !context.ruleset) {
    add(issues, "ERROR", "RULESET_MISSING", "ruleset", "A ruleset is required for import.");
  }
  if (context.sourcePageStart !== undefined && context.sourcePageEnd !== undefined) {
    if (
      context.sourcePageStart <= 0 ||
      context.sourcePageEnd <= 0 ||
      context.sourcePageStart > context.sourcePageEnd ||
      (context.sourcePageCount !== null &&
        context.sourcePageCount !== undefined &&
        context.sourcePageEnd > context.sourcePageCount)
    ) {
      add(
        issues,
        "ERROR",
        "SOURCE_PAGE_INVALID",
        "sourcePages",
        "The candidate page range is outside the source document.",
      );
    }
  }
  if (context.duplicate) {
    add(
      issues,
      "WARNING",
      "DUPLICATE_ENTITY",
      "name",
      "A possible duplicate requires an explicit add-source, replace, keep-separate, or skip decision.",
    );
  }
  return issues;
}

function validateSubentityRange(
  issues: ValidationIssue[],
  field: string,
  pageStart: number | null | undefined,
  pageEnd: number | null | undefined,
  context: ValidationContext,
) {
  if (pageStart === null || pageStart === undefined) return;
  const end = pageEnd ?? pageStart;
  if (
    pageStart <= 0 ||
    end < pageStart ||
    (context.sourcePageStart !== undefined && pageStart < context.sourcePageStart) ||
    (context.sourcePageEnd !== undefined && end > context.sourcePageEnd) ||
    (context.sourcePageCount !== null &&
      context.sourcePageCount !== undefined &&
      end > context.sourcePageCount)
  ) {
    add(
      issues,
      "ERROR",
      "SOURCE_PAGE_INVALID",
      field,
      "This element points outside the candidate source range.",
      { page: pageStart },
    );
  }
}

export function validateMonsterCandidate(
  data: CandidateMonsterData,
  context: ValidationContext = {},
): ValidationResult {
  const issues = commonIssues(context);
  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Monster name is required.");

  if (data.armorClass === null || data.armorClass <= 0)
    add(issues, "ERROR", "MONSTER_AC_INVALID", "armorClass", "Armor Class must be positive.");
  else if (data.armorClass < 5 || data.armorClass > 30)
    add(
      issues,
      "WARNING",
      "MONSTER_AC_UNUSUAL",
      "armorClass",
      `Armor Class ${data.armorClass} is unusual and was not changed.`,
    );

  if (data.hitPoints === null || data.hitPoints <= 0)
    add(issues, "ERROR", "MONSTER_HP_INVALID", "hitPoints", "Hit Points must be positive.");
  else if (data.hitPoints > 1000)
    add(
      issues,
      "WARNING",
      "MONSTER_HP_UNUSUAL",
      "hitPoints",
      `Hit Points ${data.hitPoints} is unusual and was not changed.`,
    );

  const missingAbilities = abilityFields.filter((field) => data[field] === null);
  if (missingAbilities.length === abilityFields.length) {
    add(
      issues,
      "ERROR",
      "ABILITY_GRID_INCOMPLETE",
      "abilityScores",
      `The ability grid could not be reconstructed (${missingAbilities.join(", ")} missing).`,
    );
  } else {
    for (const field of missingAbilities)
      add(issues, "ERROR", "ABILITY_SCORE_MISSING", field, `${field} was not detected.`);
  }
  for (const field of abilityFields) {
    const score = data[field];
    if (score !== null && (score < 1 || score > 30))
      add(
        issues,
        "WARNING",
        "ABILITY_SCORE_OUT_OF_RANGE",
        field,
        `${field} is outside the usual 1–30 range and was not changed.`,
      );
  }

  const challenge = data.challengeRating.trim();
  const supportedChallenge = new Set([
    "0",
    "1/8",
    "1/4",
    "1/2",
    ...Array.from({ length: 30 }, (_, index) => String(index + 1)),
  ]);
  if (!supportedChallenge.has(challenge) || data.challengeRatingValue === null)
    add(
      issues,
      "ERROR",
      "CHALLENGE_RATING_INVALID",
      "challengeRating",
      "Challenge Rating must be explicitly 0, a supported fraction, or 1–30.",
    );

  if (data.hitDice && !/^\d+d\d+(?:\s*[+-]\s*\d+)?$/i.test(data.hitDice.trim())) {
    const suspect = /(?:^|\W)l+d\d|d[BIl](?:\W|$)/i.test(data.hitDice);
    add(
      issues,
      suspect ? "WARNING" : "ERROR",
      suspect ? "SUSPECT_OCR_DICE" : "INVALID_DICE",
      "hitDice",
      `The dice expression looks ${suspect ? "like an OCR error" : "invalid"}; it was not changed.`,
    );
  }
  if (!data.actions.length)
    add(issues, "WARNING", "MONSTER_ACTIONS_NOT_DETECTED", "actions", "No actions were detected.");
  return result(issues);
}

export function validateSpellCandidateData(
  data: CandidateSpellData,
  context: ValidationContext = {},
): ValidationResult {
  const issues = commonIssues(context);
  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Spell name is required.");
  if (data.level === null || data.level < 0 || data.level > 9)
    add(issues, "ERROR", "SPELL_LEVEL_INVALID", "level", "Spell level must be between 0 and 9.");
  if (!data.school)
    add(issues, "ERROR", "SPELL_SCHOOL_MISSING", "school", "Spell school is required.");
  for (const [field, value, label] of [
    ["castingTime", data.castingTime, "Casting time"],
    ["range", data.range, "Range"],
    ["duration", data.duration, "Duration"],
    ["description", data.description, "Description"],
  ] as const) {
    if (!value.trim()) add(issues, "ERROR", "SPELL_FIELD_MISSING", field, `${label} is required.`);
  }
  if (!data.verbal && !data.somatic && !data.material)
    add(
      issues,
      "ERROR",
      "SPELL_COMPONENTS_MISSING",
      "components",
      "At least one spell component is required.",
    );
  if (data.material && !data.materialDescription)
    add(
      issues,
      "WARNING",
      "SPELL_MATERIAL_TEXT_MISSING",
      "materialDescription",
      "The material component text was not detected.",
    );
  return result(issues);
}

export function validateMagicItemCandidateData(
  data: CandidateMagicItemData,
  context: ValidationContext = {},
): ValidationResult {
  const issues = commonIssues(context);
  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Magic item name is required.");
  if (!data.description.trim())
    add(
      issues,
      "ERROR",
      "MAGIC_ITEM_DESCRIPTION_MISSING",
      "description",
      "Magic item description is required.",
    );
  if (data.category === "OTHER")
    add(
      issues,
      "WARNING",
      "MAGIC_ITEM_CATEGORY_UNKNOWN",
      "category",
      "The item category needs review.",
    );
  if (data.rarity === "UNKNOWN")
    add(
      issues,
      "WARNING",
      "MAGIC_ITEM_RARITY_UNKNOWN",
      "rarity",
      "The item remains usable, but its rarity was not recognized.",
    );
  return result(issues);
}

type FullClassCandidate = Extract<CandidateClassData, { candidateKind: "CLASS" }>;

function progressionLevelsByFeature(data: FullClassCandidate): Map<string, number[]> {
  const levels = new Map<string, number[]>();
  for (const row of data.progression) {
    for (const featureName of row.featureNames) {
      const normalized = normalizeValidationName(featureName);
      if (!normalized || normalized === "none" || normalized === "—") continue;
      levels.set(normalized, [...(levels.get(normalized) ?? []), row.level]);
    }
  }
  return levels;
}

export function resolveClassFeatureLevels(data: CandidateClassData): CandidateClassData {
  if (data.candidateKind === "SUBCLASS") return data;
  const levelsByFeature = progressionLevelsByFeature(data);
  const resolveFeature = <T extends FullClassCandidate["features"][number]>(feature: T): T => {
    if (feature.level !== null) return feature;
    const levels = [...new Set(levelsByFeature.get(normalizeValidationName(feature.name)) ?? [])];
    return levels.length === 1 ? { ...feature, level: levels[0] } : feature;
  };
  return {
    ...data,
    progression: [...data.progression].sort((left, right) => left.level - right.level),
    features: data.features.map(resolveFeature),
    subclasses: data.subclasses.map((subclass) => ({
      ...subclass,
      features: subclass.features.map(resolveFeature),
    })),
  };
}

function validateFeature(
  issues: ValidationIssue[],
  feature: FullClassCandidate["features"][number],
  field: string,
  context: ValidationContext,
) {
  if (feature.excluded) return;
  if (!feature.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", `${field}.name`, "Feature name is required.");
  if (!feature.description.trim())
    add(
      issues,
      "ERROR",
      "CLASS_FEATURE_DESCRIPTION_MISSING",
      `${field}.description`,
      `Feature ${feature.name || "(unnamed)"} has no description.`,
    );
  if (feature.level === null)
    add(
      issues,
      "ERROR",
      "CLASS_FEATURE_LEVEL_MISSING",
      `${field}.level`,
      `Feature ${feature.name || "(unnamed)"} needs a level or must be explicitly excluded.`,
      { page: feature.pageStart ?? undefined },
    );
  else if (feature.level < 1 || feature.level > 20)
    add(
      issues,
      "ERROR",
      "CLASS_FEATURE_LEVEL_INVALID",
      `${field}.level`,
      `Feature ${feature.name || "(unnamed)"} has a level outside 1–20; it was not changed.`,
      { page: feature.pageStart ?? undefined },
    );
  validateSubentityRange(issues, field, feature.pageStart, feature.pageEnd, context);
}

export function validateClassCandidate(
  candidateData: CandidateClassData,
  context: ValidationContext = {},
): ValidationResult {
  const data = resolveClassFeatureLevels(candidateData);
  const issues = commonIssues(context);
  if (data.candidateKind === "SUBCLASS") {
    if (!data.subclass.name.trim())
      add(issues, "ERROR", "ENTITY_NAME_MISSING", "subclass.name", "Subclass name is required.");
    if (!context.parentEntityResolved)
      add(
        issues,
        "ERROR",
        "SUBCLASS_PARENT_UNRESOLVED",
        "parentClassName",
        "Select a parent class in the same ruleset before approval.",
      );
    validateSubentityRange(
      issues,
      "subclass",
      data.subclass.pageStart,
      data.subclass.pageEnd,
      context,
    );
    for (const [index, feature] of data.subclass.features.entries()) {
      validateFeature(issues, feature, `subclass.features.${index}`, context);
      if (
        !feature.excluded &&
        feature.pageStart !== null &&
        (feature.pageStart < data.subclass.pageStart ||
          (feature.pageEnd ?? feature.pageStart) > data.subclass.pageEnd)
      ) {
        add(
          issues,
          "ERROR",
          "SUBCLASS_FEATURE_OUTSIDE_BOUNDARY",
          `subclass.features.${index}`,
          `Feature ${feature.name || "(unnamed)"} falls outside its subclass source range.`,
          { page: feature.pageStart },
        );
      }
    }
    return result(issues);
  }

  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Class name is required.");
  if (![6, 8, 10, 12].includes(data.hitDie ?? 0))
    add(issues, "ERROR", "CLASS_HIT_DIE_INVALID", "hitDie", "Choose a valid class hit die.");

  const originalLevels =
    candidateData.candidateKind === "CLASS"
      ? candidateData.progression.map((row) => row.level)
      : [];
  const levels = data.progression.map((row) => row.level);
  const duplicateLevels = [
    ...new Set(levels.filter((level, index) => levels.indexOf(level) !== index)),
  ];
  if (duplicateLevels.length)
    add(
      issues,
      "ERROR",
      "CLASS_PROGRESSION_DUPLICATE_LEVEL",
      "progression",
      `Progression contains duplicate level rows: ${duplicateLevels.join(", ")}.`,
    );
  if (originalLevels.some((level, index) => index > 0 && level < originalLevels[index - 1]!))
    add(
      issues,
      "INFO",
      "CLASS_PROGRESSION_REORDERED",
      "progression",
      "Progression rows will be stored in level order.",
    );
  if (levels.some((level) => level < 1 || level > 20))
    add(
      issues,
      "ERROR",
      "CLASS_PROGRESSION_LEVEL_INVALID",
      "progression",
      "Progression levels must be between 1 and 20.",
    );
  if (!levels.length) {
    add(
      issues,
      "WARNING",
      "CLASS_PROGRESSION_NOT_DETECTED",
      "progression",
      "No class progression table was detected; a partial class document may still be reviewed.",
    );
  } else {
    const expectsCompleteTable = levels.includes(20) || levels.length >= 15;
    if (expectsCompleteTable) {
      const missing = Array.from({ length: 20 }, (_, index) => index + 1).filter(
        (level) => !levels.includes(level),
      );
      if (missing.length)
        add(
          issues,
          "ERROR",
          "CLASS_PROGRESSION_INCOMPLETE",
          "progression",
          `The detected full progression is missing level${missing.length === 1 ? "" : "s"} ${missing.join(", ")}.`,
        );
    }
  }

  if (context.ruleset === "DND_5E_2014" || context.ruleset === "DND_5E_2024") {
    for (const row of data.progression) {
      if (
        row.proficiencyBonus !== null &&
        row.proficiencyBonus !== expectedProficiencyBonus(row.level)
      ) {
        add(
          issues,
          "WARNING",
          "CLASS_PROFICIENCY_BONUS_UNUSUAL",
          `progression.level.${row.level}.proficiencyBonus`,
          `Level ${row.level} has proficiency bonus +${row.proficiencyBonus}; expected +${expectedProficiencyBonus(row.level)} for this ruleset. It was not changed.`,
          { page: row.sourcePage ?? undefined },
        );
      }
      validateSubentityRange(
        issues,
        `progression.level.${row.level}`,
        row.sourcePage,
        row.sourcePage,
        context,
      );
    }
  }

  const progressionFeatures = progressionLevelsByFeature(data);
  const progressionFeatureLabels = new Map<string, string>();
  for (const row of data.progression)
    for (const featureName of row.featureNames) {
      const normalized = normalizeValidationName(featureName);
      if (normalized) progressionFeatureLabels.set(normalized, featureName);
    }
  const includedClassFeatures = data.features.filter((feature) => !feature.excluded);
  const describedNames = new Set(
    includedClassFeatures.map((feature) => normalizeValidationName(feature.name)).filter(Boolean),
  );
  for (const [name, featureLevels] of progressionFeatures) {
    if (
      !describedNames.has(name) &&
      !isSubclassProgressionPlaceholder(name) &&
      !progressionFeatureReferencesDescription(name, describedNames)
    )
      add(
        issues,
        "WARNING",
        "PROGRESSION_FEATURE_NOT_FOUND",
        `progression.level.${featureLevels[0]}`,
        `Progression feature “${progressionFeatureLabels.get(name) ?? name}” has no detected class feature description.`,
        {
          page:
            data.progression.find((row) => row.level === featureLevels[0])?.sourcePage ?? undefined,
        },
      );
  }
  for (const [index, feature] of data.features.entries()) {
    validateFeature(issues, feature, `features.${index}`, context);
    if (feature.excluded) continue;
    const normalized = normalizeValidationName(feature.name);
    const progressionLevels = [...new Set(progressionFeatures.get(normalized) ?? [])];
    if (!progressionLevels.length)
      add(
        issues,
        "WARNING",
        "CLASS_FEATURE_NOT_IN_PROGRESSION",
        `features.${index}`,
        `Feature ${feature.name || "(unnamed)"} does not appear in the progression table.`,
        { page: feature.pageStart ?? undefined },
      );
    else if (feature.level !== null && !progressionLevels.includes(feature.level))
      add(
        issues,
        "ERROR",
        "FEATURE_LEVEL_CONFLICT",
        `features.${index}.level`,
        `Feature ${feature.name} is level ${feature.level}, but progression places it at ${progressionLevels.join("/")}.`,
        { page: feature.pageStart ?? undefined },
      );
  }

  for (const [subclassIndex, subclass] of data.subclasses.entries()) {
    if (subclass.excluded) continue;
    const subclassField = `subclasses.${subclassIndex}`;
    if (!subclass.name.trim())
      add(
        issues,
        "ERROR",
        "ENTITY_NAME_MISSING",
        `${subclassField}.name`,
        "Subclass name is required or the detected subclass must be explicitly excluded.",
      );
    validateSubentityRange(issues, subclassField, subclass.pageStart, subclass.pageEnd, context);
    for (const [featureIndex, feature] of subclass.features.entries()) {
      const featureField = `${subclassField}.features.${featureIndex}`;
      validateFeature(issues, feature, featureField, context);
      if (
        !feature.excluded &&
        feature.pageStart !== null &&
        (feature.pageStart < subclass.pageStart ||
          (feature.pageEnd ?? feature.pageStart) > subclass.pageEnd)
      )
        add(
          issues,
          "ERROR",
          "SUBCLASS_FEATURE_OUTSIDE_BOUNDARY",
          featureField,
          `Feature ${feature.name || "(unnamed)"} falls outside ${subclass.name}'s source range.`,
          { page: feature.pageStart },
        );
    }
  }
  return result(issues);
}

export function validateFeatCandidateData(
  data: CandidateFeatData,
  context: ValidationContext = {},
): ValidationResult {
  const issues = commonIssues(context);
  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Feat name is required.");
  if (!data.description.trim())
    add(
      issues,
      "ERROR",
      "FEAT_DESCRIPTION_MISSING",
      "description",
      "Feat description is required.",
    );
  return result(issues);
}

export function validateSpeciesCandidateData(
  data: CandidateSpeciesData,
  context: ValidationContext = {},
): ValidationResult {
  const issues = commonIssues(context);
  const validateTrait = (
    trait: {
      name: string;
      description: string;
      pageStart: number | null;
      pageEnd: number | null;
      excluded?: boolean;
    },
    field: string,
    boundary?: { pageStart: number; pageEnd: number },
  ) => {
    if (trait.excluded) return;
    if (!trait.name.trim())
      add(issues, "ERROR", "ENTITY_NAME_MISSING", `${field}.name`, "Trait name is required.");
    if (!trait.description.trim())
      add(
        issues,
        "ERROR",
        "DESCRIPTION_MISSING",
        `${field}.description`,
        `Trait ${trait.name || "(unnamed)"} has no description.`,
      );
    validateSubentityRange(issues, field, trait.pageStart, trait.pageEnd, context);
    if (
      boundary &&
      trait.pageStart !== null &&
      (trait.pageStart < boundary.pageStart ||
        (trait.pageEnd ?? trait.pageStart) > boundary.pageEnd)
    )
      add(
        issues,
        "ERROR",
        "VARIANT_TRAIT_OUTSIDE_BOUNDARY",
        field,
        `Trait ${trait.name || "(unnamed)"} falls outside its variant source range.`,
        { page: trait.pageStart },
      );
  };
  if (data.candidateKind === "VARIANT") {
    if (!data.variant.name.trim())
      add(issues, "ERROR", "ENTITY_NAME_MISSING", "variant.name", "Variant name is required.");
    if (!context.parentEntityResolved)
      add(
        issues,
        "ERROR",
        "SPECIES_PARENT_UNRESOLVED",
        "parentSpeciesName",
        "Select a parent Species in the same ruleset before approval.",
      );
    if (!data.variant.traits.some((trait) => !trait.excluded))
      add(
        issues,
        "ERROR",
        "SPECIES_TRAITS_MISSING",
        "variant.traits",
        "The variant needs at least one included trait.",
      );
    validateSubentityRange(
      issues,
      "variant",
      data.variant.pageStart,
      data.variant.pageEnd,
      context,
    );
    for (const [index, trait] of data.variant.traits.entries())
      validateTrait(trait, `variant.traits.${index}`, data.variant);
    return result(issues);
  }
  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Species name is required.");
  if (!data.traits.some((trait) => !trait.excluded))
    add(
      issues,
      "ERROR",
      "SPECIES_TRAITS_MISSING",
      "traits",
      "Species needs at least one included trait.",
    );
  for (const [index, trait] of data.traits.entries()) validateTrait(trait, `traits.${index}`);
  for (const [index, variant] of data.variants.entries()) {
    if (variant.excluded) continue;
    if (!variant.name.trim())
      add(
        issues,
        "ERROR",
        "ENTITY_NAME_MISSING",
        `variants.${index}.name`,
        "Variant name is required or the variant must be explicitly excluded.",
      );
    if (!variant.traits.some((trait) => !trait.excluded))
      add(
        issues,
        "WARNING",
        "SPECIES_TRAITS_MISSING",
        `variants.${index}.traits`,
        `Variant ${variant.name || "(unnamed)"} has no included traits.`,
      );
    validateSubentityRange(
      issues,
      `variants.${index}`,
      variant.pageStart,
      variant.pageEnd,
      context,
    );
    for (const [traitIndex, trait] of variant.traits.entries())
      validateTrait(trait, `variants.${index}.traits.${traitIndex}`, variant);
  }
  return result(issues);
}

export function validateBackgroundCandidateData(
  data: CandidateBackgroundData,
  context: ValidationContext = {},
): ValidationResult {
  const issues = commonIssues(context);
  if (!data.name.trim())
    add(issues, "ERROR", "ENTITY_NAME_MISSING", "name", "Background name is required.");
  const useful = Boolean(
    data.description?.trim() ||
    data.skillProficiencies.length ||
    data.toolProficiencies.length ||
    data.languages.length ||
    data.equipmentDescription?.trim() ||
    data.originFeatText?.trim() ||
    data.features.some((feature) => !feature.excluded) ||
    data.characteristicTables.some((table) => table.entries.length),
  );
  if (!useful)
    add(
      issues,
      "ERROR",
      "BACKGROUND_CONTENT_MISSING",
      "content",
      "The background has no useful structured or descriptive content.",
    );
  for (const [index, feature] of data.features.entries()) {
    if (feature.excluded) continue;
    if (!feature.name.trim())
      add(
        issues,
        "ERROR",
        "ENTITY_NAME_MISSING",
        `features.${index}.name`,
        "Background feature name is required or the feature must be explicitly excluded.",
      );
    if (!feature.description.trim())
      add(
        issues,
        "ERROR",
        "DESCRIPTION_MISSING",
        `features.${index}.description`,
        `Feature ${feature.name || "(unnamed)"} has no description.`,
      );
    validateSubentityRange(
      issues,
      `features.${index}`,
      feature.pageStart,
      feature.pageEnd,
      context,
    );
  }
  for (const [index, table] of data.characteristicTables.entries()) {
    if (!table.entries.length || table.entries.some((entry) => !entry.text.trim()))
      add(
        issues,
        "WARNING",
        "TABLE_ROW_INCOMPLETE",
        `characteristicTables.${index}`,
        `${table.title || "Characteristic table"} has no complete rows.`,
      );
  }
  return result(issues);
}

export function validateCandidateData(
  contentType: CandidateContentType,
  data:
    | CandidateMonsterData
    | CandidateSpellData
    | CandidateMagicItemData
    | CandidateClassData
    | CandidateFeatData
    | CandidateSpeciesData
    | CandidateBackgroundData,
  context: ValidationContext = {},
): ValidationResult {
  if (contentType === "MONSTERS")
    return validateMonsterCandidate(data as CandidateMonsterData, context);
  if (contentType === "SPELLS")
    return validateSpellCandidateData(data as CandidateSpellData, context);
  if (contentType === "MAGIC_ITEMS")
    return validateMagicItemCandidateData(data as CandidateMagicItemData, context);
  if (contentType === "CHARACTER_CLASSES")
    return validateClassCandidate(data as CandidateClassData, context);
  if (contentType === "FEATS") return validateFeatCandidateData(data as CandidateFeatData, context);
  if (contentType === "SPECIES")
    return validateSpeciesCandidateData(data as CandidateSpeciesData, context);
  return validateBackgroundCandidateData(data as CandidateBackgroundData, context);
}

export function canApprove(validation: ValidationResult): boolean {
  return validation.valid && !validation.issues.some((issue) => issue.severity === "ERROR");
}

export function assertCanApprove(validation: ValidationResult): void {
  const blocking = validation.issues.filter((issue) => issue.severity === "ERROR");
  if (blocking.length)
    throw new Error(
      `Approval blocked: ${blocking.map((issue) => `${issue.code}: ${issue.message}`).join(" ")}`,
    );
}

export function candidateStatusForValidation(
  validation: ValidationResult,
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW",
): "PARSED" | "NEEDS_REVIEW" {
  return validation.issues.some((issue) => issue.severity !== "INFO") || confidenceLevel === "LOW"
    ? "NEEDS_REVIEW"
    : "PARSED";
}

export function isBulkImportable(candidate: BulkCandidateState): boolean {
  return (
    candidate.confidenceLevel === "HIGH" &&
    candidate.status === "PARSED" &&
    !candidate.hasDuplicate &&
    canApprove(candidate.validation)
  );
}

export function validationIssues(value: unknown): ValidationIssue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.code !== "string" || typeof candidate.message !== "string") return [];
    const severity = candidate.severity === "INVALID" ? "ERROR" : candidate.severity;
    if (severity !== "INFO" && severity !== "WARNING" && severity !== "ERROR") return [];
    return [
      {
        code: candidate.code,
        severity,
        message: candidate.message,
        ...(typeof candidate.field === "string" ? { field: candidate.field } : {}),
        ...(typeof candidate.page === "number" ? { page: candidate.page } : {}),
        ...(typeof candidate.relatedEntityId === "string"
          ? { relatedEntityId: candidate.relatedEntityId }
          : {}),
      },
    ];
  });
}

export function validationFromPersisted(
  validationValue: unknown,
  legacyErrors?: unknown,
  legacyWarnings?: unknown,
): ValidationResult {
  const persisted = validationIssues(validationValue);
  const issues = persisted.length
    ? persisted
    : [...validationIssues(legacyErrors), ...validationIssues(legacyWarnings)];
  return result(issues);
}

export function mergeValidationIssues(...values: unknown[]): ValidationResult {
  const seen = new Set<string>();
  const issues = values.flatMap(validationIssues).filter((issue) => {
    // Worker and application validators can report the same field-level issue,
    // with only the application-side copy carrying a source page.
    const key = `${issue.severity}:${issue.code}:${issue.field ?? ""}:${issue.relatedEntityId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return result(issues);
}

export function legacyIssueBuckets(validation: ValidationResult) {
  return {
    validationErrors: validation.issues.filter((issue) => issue.severity === "ERROR"),
    warnings: validation.issues.filter((issue) => issue.severity === "WARNING"),
  };
}
