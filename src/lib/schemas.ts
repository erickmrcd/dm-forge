import { z } from "zod";

const requiredText = z.string().trim().min(1, "This field is required.").max(200);
const longText = z.string().trim().max(20_000).default("");
const optionalInteger = (min?: number, max?: number) =>
  z.preprocess(
    (value) => (value === "" || value === null ? undefined : Number(value)),
    z
      .number()
      .int()
      .min(min ?? Number.MIN_SAFE_INTEGER)
      .max(max ?? Number.MAX_SAFE_INTEGER)
      .optional(),
  );
const integer = (min?: number, max?: number) =>
  z.preprocess(
    (value) => Number(value),
    z
      .number()
      .int()
      .min(min ?? Number.MIN_SAFE_INTEGER)
      .max(max ?? Number.MAX_SAFE_INTEGER),
  );

export const campaignSchema = z.object({ name: requiredText, description: longText });

export const adventureSchema = z
  .object({
    campaignId: requiredText,
    name: requiredText,
    description: longText,
    recommendedLevelMin: optionalInteger(1, 20),
    recommendedLevelMax: optionalInteger(1, 20),
    status: z.enum(["DRAFT", "READY", "RUNNING", "COMPLETED", "ARCHIVED"]),
  })
  .refine(
    (data) =>
      data.recommendedLevelMin === undefined ||
      data.recommendedLevelMax === undefined ||
      data.recommendedLevelMin <= data.recommendedLevelMax,
    { message: "The minimum level cannot exceed the maximum level." },
  );

export const chapterSchema = z.object({
  adventureId: requiredText,
  title: requiredText,
  summary: longText,
});

export const sceneSchema = z.object({
  chapterId: requiredText,
  title: requiredText,
  summary: longText,
  readAloud: longText,
  dmNotes: longText,
});

const optionalStat = optionalInteger(1, 30);

export const npcSchema = z.object({
  campaignId: requiredText,
  name: requiredText,
  title: z.string().trim().max(200).default(""),
  description: longText,
  appearance: longText,
  personality: longText,
  motivation: longText,
  secret: longText,
  notes: longText,
  armorClass: optionalInteger(0, 40),
  hitPoints: optionalInteger(0, 100_000),
  speed: z.string().trim().max(100).optional(),
  strength: optionalStat,
  dexterity: optionalStat,
  constitution: optionalStat,
  intelligence: optionalStat,
  wisdom: optionalStat,
  charisma: optionalStat,
  baseMonsterId: z.preprocess(
    (value) => (value === "" || value === null ? null : value),
    z.string().min(1).nullable().optional(),
  ),
});

export const monsterSchema = z.object({
  name: requiredText,
  size: requiredText,
  type: requiredText,
  subtype: z.string().trim().max(100).optional(),
  alignment: requiredText,
  armorClass: integer(0, 40),
  armorClassDescription: z.string().trim().max(500).optional(),
  hitPoints: integer(1, 100_000),
  hitDice: requiredText,
  speed: requiredText,
  walkSpeed: optionalInteger(0, 1000),
  flySpeed: optionalInteger(0, 1000),
  swimSpeed: optionalInteger(0, 1000),
  climbSpeed: optionalInteger(0, 1000),
  burrowSpeed: optionalInteger(0, 1000),
  strength: integer(1, 30),
  dexterity: integer(1, 30),
  constitution: integer(1, 30),
  intelligence: integer(1, 30),
  wisdom: integer(1, 30),
  charisma: integer(1, 30),
  challengeRating: requiredText,
  proficiencyBonus: optionalInteger(1, 20),
  experiencePoints: optionalInteger(0, 10_000_000),
  savingThrows: z.string().trim().default(""),
  skills: z.string().trim().default(""),
  damageVulnerabilities: z.string().trim().default(""),
  damageResistances: z.string().trim().default(""),
  damageImmunities: z.string().trim().default(""),
  conditionImmunities: z.string().trim().default(""),
  senses: z.string().trim().max(1000).default(""),
  passivePerception: optionalInteger(0, 100),
  languages: z.string().trim().max(1000).default(""),
  traits: longText,
  actions: longText,
  bonusActions: longText,
  reactions: longText,
  legendaryActions: longText,
  sourceReference: z.string().trim().max(500).default(""),
  notes: longText,
});

export const encounterSchema = z.object({
  adventureId: requiredText,
  name: requiredText,
  description: longText,
  notes: longText,
});

export const encounterMonsterSchema = z.object({
  monsterId: requiredText,
  quantity: integer(1, 1000),
  notes: z.string().trim().max(2000).default(""),
});

export const puzzleSchema = z.object({
  adventureId: requiredText,
  name: requiredText,
  purpose: longText,
  setup: longText,
  solution: longText,
  failureOutcome: longText,
  partialSuccessOutcome: longText,
  successOutcome: longText,
  notes: longText,
});

export const puzzleClueSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  difficultyClass: optionalInteger(0, 40),
  skill: z.string().trim().max(100).optional(),
  visibility: z.enum(["OBVIOUS", "DISCOVERABLE", "HIDDEN"]),
});
