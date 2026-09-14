import { z } from "zod";
import { documentMarkdownMetadataSchema } from "./markdown-metadata";
import { statBlockEntrySchema } from "../../domain/monster";

export const documentLanguageSchema = z.enum(["AUTO", "ENGLISH", "SPANISH", "ENGLISH_SPANISH"]);
export const rulesetSchema = z.enum(["DND_5E_2014", "DND_5E_2024", "OTHER"]);

const nullableInteger = z.number().int().nullable();
const nullableString = z.string().nullable();

export const candidateMonsterSchema = z
  .object({
    name: z.string(),
    size: z.string(),
    type: z.string(),
    subtype: nullableString,
    alignment: z.string(),
    armorClass: nullableInteger,
    armorClassDescription: nullableString,
    hitPoints: nullableInteger,
    hitDice: z.string(),
    speed: z.string(),
    walkSpeed: nullableInteger,
    flySpeed: nullableInteger,
    swimSpeed: nullableInteger,
    climbSpeed: nullableInteger,
    burrowSpeed: nullableInteger,
    hover: z.boolean(),
    strength: nullableInteger,
    dexterity: nullableInteger,
    constitution: nullableInteger,
    intelligence: nullableInteger,
    wisdom: nullableInteger,
    charisma: nullableInteger,
    savingThrows: z.record(z.string(), z.string()),
    skills: z.record(z.string(), z.string()),
    damageVulnerabilities: z.array(z.string()),
    damageResistances: z.array(z.string()),
    damageImmunities: z.array(z.string()),
    conditionImmunities: z.array(z.string()),
    senses: z.string(),
    passivePerception: nullableInteger,
    languages: z.string(),
    challengeRating: z.string(),
    challengeRatingValue: z.number().nullable(),
    experiencePoints: nullableInteger,
    proficiencyBonus: nullableInteger,
    traits: z.array(statBlockEntrySchema),
    actions: z.array(statBlockEntrySchema),
    bonusActions: z.array(statBlockEntrySchema),
    reactions: z.array(statBlockEntrySchema),
    legendaryActions: z.array(statBlockEntrySchema),
    lairActions: z.array(statBlockEntrySchema),
    regionalEffects: z.array(statBlockEntrySchema),
    spellcasting: z.array(statBlockEntrySchema),
  })
  .strict();

export const spellSchoolSchema = z.enum([
  "ABJURATION",
  "CONJURATION",
  "DIVINATION",
  "ENCHANTMENT",
  "EVOCATION",
  "ILLUSION",
  "NECROMANCY",
  "TRANSMUTATION",
]);

export const candidateSpellSchema = z
  .object({
    name: z.string(),
    level: z.number().int().nullable(),
    school: spellSchoolSchema.nullable(),
    castingTime: z.string(),
    range: z.string(),
    verbal: z.boolean(),
    somatic: z.boolean(),
    material: z.boolean(),
    materialDescription: nullableString,
    componentSourceText: nullableString,
    duration: z.string(),
    concentration: z.boolean(),
    ritual: z.boolean(),
    description: z.string(),
    higherLevels: nullableString,
    classNames: z.array(z.string()),
  })
  .strict();

export const magicItemCategorySchema = z.enum([
  "ARMOR",
  "POTION",
  "RING",
  "ROD",
  "SCROLL",
  "STAFF",
  "WAND",
  "WEAPON",
  "WONDROUS_ITEM",
  "OTHER",
]);

export const magicItemRaritySchema = z.enum([
  "COMMON",
  "UNCOMMON",
  "RARE",
  "VERY_RARE",
  "LEGENDARY",
  "ARTIFACT",
  "VARIES",
  "UNKNOWN",
]);

export const candidateMagicItemSchema = z
  .object({
    name: z.string(),
    category: magicItemCategorySchema,
    rarity: magicItemRaritySchema,
    requiresAttunement: z.boolean(),
    attunementRequirements: nullableString,
    description: z.string(),
  })
  .strict();

export const candidateFeatureSchema = z.object({
  name: z.string(),
  level: z.number().int().nullable(),
  description: z.string(),
  order: z.number().int().nonnegative(),
  pageStart: z.number().int().nullable(),
  pageEnd: z.number().int().nullable(),
  excluded: z.boolean().optional(),
});

export const candidateSubclassDataSchema = z.object({
  name: z.string(),
  description: nullableString,
  parentClassName: nullableString,
  features: z.array(candidateFeatureSchema),
  pageStart: z.number().int(),
  pageEnd: z.number().int(),
  excluded: z.boolean().optional(),
});

export const candidateClassSchema = z.discriminatedUnion("candidateKind", [
  z.object({
    candidateKind: z.literal("CLASS"),
    name: z.string(),
    description: nullableString,
    hitDie: z.number().int().nullable(),
    hitDieSourceText: nullableString,
    primaryAbilities: z.array(z.string()),
    savingThrowProficiencies: z.array(z.string()),
    armorProficiencies: z.array(z.string()),
    weaponProficiencies: z.array(z.string()),
    toolProficiencies: z.array(z.string()),
    skillChoices: z.record(z.string(), z.unknown()),
    startingEquipment: z.array(z.unknown()),
    startingGold: nullableString,
    progression: z.array(
      z.object({
        level: z.number().int(),
        proficiencyBonus: nullableInteger,
        featureNames: z.array(z.string()),
        progressionData: z.record(z.string(), z.unknown()),
        sourcePage: nullableInteger,
        tableConfidence: z.number().min(0).max(1),
      }),
    ),
    features: z.array(candidateFeatureSchema),
    subclasses: z.array(candidateSubclassDataSchema),
  }),
  z.object({
    candidateKind: z.literal("SUBCLASS"),
    parentClassName: nullableString,
    subclass: candidateSubclassDataSchema,
  }),
]);

export const candidateFeatSchema = z
  .object({
    name: z.string(),
    prerequisiteText: nullableString,
    repeatable: z.boolean().nullable(),
    description: z.string(),
  })
  .strict();

export const speciesSizeSchema = z.enum(["TINY", "SMALL", "MEDIUM", "LARGE", "HUGE", "GARGANTUAN"]);

export const abilityScoreBonusSchema = z.object({
  ability: z.enum(["STRENGTH", "DEXTERITY", "CONSTITUTION", "INTELLIGENCE", "WISDOM", "CHARISMA"]),
  bonus: z.number().int(),
});

export const candidateSpeciesTraitSchema = z.object({
  name: z.string(),
  description: z.string(),
  order: z.number().int().nonnegative(),
  pageStart: z.number().int().nullable(),
  pageEnd: z.number().int().nullable(),
  excluded: z.boolean().optional(),
});

export const candidateSpeciesVariantSchema = z.object({
  name: z.string(),
  variantType: z.enum(["SUBRACE", "VARIANT", "LINEAGE", "OTHER"]),
  sourceEntityTerm: nullableString,
  description: nullableString,
  abilityScoreBonuses: z.array(abilityScoreBonusSchema),
  abilityScoreSourceText: nullableString,
  traits: z.array(candidateSpeciesTraitSchema),
  pageStart: z.number().int(),
  pageEnd: z.number().int(),
  excluded: z.boolean().optional(),
});

export const candidateSpeciesSchema = z.discriminatedUnion("candidateKind", [
  z.object({
    candidateKind: z.literal("SPECIES"),
    name: z.string(),
    description: nullableString,
    sourceEntityTerm: nullableString,
    size: speciesSizeSchema.nullable(),
    sizeOptions: z.array(speciesSizeSchema),
    sizeSourceText: nullableString,
    speed: nullableString,
    walkSpeed: nullableInteger,
    flySpeed: nullableInteger,
    swimSpeed: nullableInteger,
    climbSpeed: nullableInteger,
    creatureType: nullableString,
    typicalAlignment: nullableString,
    ageDescription: nullableString,
    languages: z.array(z.string()),
    languageChoiceCount: nullableInteger,
    languageChoiceDescription: nullableString,
    abilityScoreBonuses: z.array(abilityScoreBonusSchema),
    abilityScoreSourceText: nullableString,
    traits: z.array(candidateSpeciesTraitSchema),
    variants: z.array(candidateSpeciesVariantSchema),
  }),
  z.object({
    candidateKind: z.literal("VARIANT"),
    parentSpeciesName: nullableString,
    variant: candidateSpeciesVariantSchema,
  }),
]);

export const backgroundCharacteristicEntrySchema = z.object({
  roll: z.union([z.number().int(), z.string()]).optional(),
  text: z.string(),
});

export const backgroundCharacteristicTableSchema = z.object({
  type: z.enum(["PERSONALITY_TRAIT", "IDEAL", "BOND", "FLAW", "OTHER"]),
  title: z.string(),
  dieExpression: nullableString,
  entries: z.array(backgroundCharacteristicEntrySchema),
  order: z.number().int().nonnegative(),
});

export const candidateBackgroundFeatureSchema = z.object({
  name: z.string(),
  description: z.string(),
  order: z.number().int().nonnegative(),
  pageStart: z.number().int().nullable(),
  pageEnd: z.number().int().nullable(),
  excluded: z.boolean().optional(),
});

export const candidateBackgroundSchema = z
  .object({
    name: z.string(),
    description: nullableString,
    skillProficiencies: z.array(z.string()),
    toolProficiencies: z.array(z.string()),
    languages: z.array(z.string()),
    languageChoiceCount: nullableInteger,
    languageChoiceDescription: nullableString,
    equipmentDescription: nullableString,
    equipmentEntries: z.array(z.unknown()),
    startingGold: nullableString,
    abilityScoreOptions: z.array(z.unknown()),
    originFeatText: nullableString,
    features: z.array(candidateBackgroundFeatureSchema),
    characteristicTables: z.array(backgroundCharacteristicTableSchema),
  })
  .strict();

const issueSchema = z.object({
  severity: z.enum(["INFO", "WARNING", "ERROR", "INVALID"]),
  field: z.string(),
  code: z.string(),
  message: z.string(),
  page: z.number().int().positive().optional(),
  relatedEntityId: z.string().optional(),
});

const textItemSchema = z.object({
  text: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  confidence: z.number().optional(),
  block: z.number().int().optional(),
  line: z.number().int().optional(),
});

const pageSchema = z.object({
  pageNumber: z.number().int().positive(),
  width: z.number().positive(),
  height: z.number().positive(),
  extractionMethod: z.enum(["NATIVE", "OCR"]),
  items: z.array(textItemSchema),
  regions: z.array(z.record(z.string(), z.unknown())),
  extractionMetadata: z.record(z.string(), z.unknown()),
  error: z.string().optional(),
});

export const sourceFragmentSchema = z.object({
  pageNumber: z.number().int().positive(),
  text: z.string(),
  rawMarkdown: z.string().optional(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  readingOrder: z.number().int().nonnegative(),
  regionRole: z.string(),
  relevance: z.string(),
  headingLevel: z.number().int().min(1).max(6).optional(),
  entryHeading: z.boolean().optional(),
  cells: z.array(z.string()).optional(),
  markdownStart: z.number().int().nonnegative().optional(),
  markdownEnd: z.number().int().positive().optional(),
  items: z.array(textItemSchema).optional(),
  parserDiagnostics: z.record(z.string(), z.unknown()).optional(),
});

export const workerCandidateSchema = z.object({
  candidateKind: z.enum(["CLASS", "SUBCLASS", "SPECIES", "VARIANT"]).optional(),
  sourcePageStart: z.number().int().positive(),
  sourcePageEnd: z.number().int().positive(),
  extractionMethod: z.enum(["NATIVE", "OCR", "HYBRID"]),
  rawText: z.string().min(1),
  rawMarkdown: z.string().optional(),
  sourceFragments: z.array(sourceFragmentSchema),
  detectionConfidence: z.number().min(0).max(1),
  ocrConfidence: z.number().min(0).max(1).nullable(),
  parsedData: z.union([
    candidateMonsterSchema,
    candidateSpellSchema,
    candidateMagicItemSchema,
    candidateClassSchema,
    candidateFeatSchema,
    candidateSpeciesSchema,
    candidateBackgroundSchema,
  ]),
  fieldConfidence: z.record(z.string(), z.number().min(0).max(1)),
  confidence: z.number().min(0).max(1),
  confidenceLevel: z.enum(["HIGH", "MEDIUM", "LOW"]),
  status: z.enum(["PARSED", "NEEDS_REVIEW", "FAILED"]),
  validationErrors: z.array(issueSchema),
  warnings: z.array(issueSchema),
  signals: z.record(z.string(), z.boolean()),
  region: z.record(z.string(), z.number()),
  layoutAmbiguous: z.boolean(),
  forceReview: z.boolean(),
  continuationConfidence: z.number().min(0).max(1).nullable(),
  possibleContinuation: z
    .object({
      pageNumber: z.number().int().positive(),
      confidence: z.number().min(0).max(1),
      signals: z.record(z.string(), z.boolean()),
    })
    .nullable(),
});

const workerStatsSchema = z.object({
  totalPages: z.number().int().nonnegative(),
  processedPages: z.number().int().nonnegative(),
  nativePages: z.number().int().nonnegative(),
  ocrPages: z.number().int().nonnegative(),
  failedPages: z.number().int().nonnegative(),
  detectedCandidates: z.number().int().nonnegative(),
  validCandidates: z.number().int().nonnegative(),
  reviewCandidates: z.number().int().nonnegative(),
  failedCandidates: z.number().int().nonnegative(),
  detectedClasses: z.number().int().nonnegative().default(0),
  detectedSubclasses: z.number().int().nonnegative().default(0),
  detectedSpecies: z.number().int().nonnegative().default(0),
  detectedVariants: z.number().int().nonnegative().default(0),
  detectedBackgrounds: z.number().int().nonnegative().default(0),
  detectedFeatures: z.number().int().nonnegative().default(0),
  characteristicTables: z.number().int().nonnegative().default(0),
  progressionRows: z.number().int().nonnegative().default(0),
  warningCount: z.number().int().nonnegative().default(0),
});

export const workerResultSchema = z.object({
  schemaVersion: z.literal(1),
  document: documentMarkdownMetadataSchema.optional(),
  jobId: z.string().min(1),
  contentType: z
    .enum([
      "MONSTERS",
      "SPELLS",
      "MAGIC_ITEMS",
      "CHARACTER_CLASSES",
      "FEATS",
      "SPECIES",
      "BACKGROUNDS",
    ])
    .default("MONSTERS"),
  extractorVersion: z.string(),
  parserVersion: z.string(),
  ocrEngine: z.string(),
  ocrVersion: z.string().nullable(),
  stats: workerStatsSchema,
  pageErrors: z.array(z.object({ pageNumber: z.number().int().positive(), message: z.string() })),
  pages: z.array(pageSchema),
  candidates: z.array(workerCandidateSchema),
});

export type CandidateMonsterData = z.infer<typeof candidateMonsterSchema>;
export type CandidateSpellData = z.infer<typeof candidateSpellSchema>;
export type CandidateMagicItemData = z.infer<typeof candidateMagicItemSchema>;
export type CandidateClassData = z.infer<typeof candidateClassSchema>;
export type CandidateFeatData = z.infer<typeof candidateFeatSchema>;
export type CandidateSpeciesData = z.infer<typeof candidateSpeciesSchema>;
export type CandidateBackgroundData = z.infer<typeof candidateBackgroundSchema>;
export type WorkerResult = z.infer<typeof workerResultSchema>;
