import { z } from "zod";

const slugSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be a lowercase kebab-case slug");
const sourceReferenceSchema = z.string().min(1).max(200);
const namedEntrySchema = z
  .object({
    name: z.string().min(1).max(200),
    description: z.string().min(1).max(20_000),
  })
  .strict();
const stringMapSchema = z.record(z.string(), z.string());

export const srdMonsterSchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(1).max(200),
    size: z.enum(["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"]),
    type: z.string().min(1).max(100),
    subtype: z.string().min(1).max(100).nullable().optional(),
    alignment: z.string().min(1).max(100),
    armorClass: z.number().int().min(0).max(40),
    armorClassDescription: z.string().min(1).max(500).nullable().optional(),
    hitPoints: z.number().int().positive(),
    hitDice: z.string().min(1).max(100),
    speeds: z
      .object({
        walk: z.number().int().nonnegative().optional(),
        fly: z.number().int().nonnegative().optional(),
        swim: z.number().int().nonnegative().optional(),
        climb: z.number().int().nonnegative().optional(),
        burrow: z.number().int().nonnegative().optional(),
        hover: z.boolean().default(false),
      })
      .strict()
      .superRefine((speeds, context) => {
        if (!Object.values(speeds).some((value) => typeof value === "number")) {
          context.addIssue({ code: "custom", message: "at least one numeric speed is required" });
        }
        if (speeds.hover && speeds.fly === undefined) {
          context.addIssue({
            code: "custom",
            path: ["hover"],
            message: "hover requires a fly speed",
          });
        }
      }),
    strength: z.number().int().min(1).max(30),
    dexterity: z.number().int().min(1).max(30),
    constitution: z.number().int().min(1).max(30),
    intelligence: z.number().int().min(1).max(30),
    wisdom: z.number().int().min(1).max(30),
    charisma: z.number().int().min(1).max(30),
    savingThrows: stringMapSchema.default({}),
    skills: stringMapSchema.default({}),
    damageVulnerabilities: z.array(z.string().min(1)).default([]),
    damageResistances: z.array(z.string().min(1)).default([]),
    damageImmunities: z.array(z.string().min(1)).default([]),
    conditionImmunities: z.array(z.string().min(1)).default([]),
    senses: z.string().max(2000).default(""),
    passivePerception: z.number().int().nonnegative().nullable().optional(),
    languages: z.string().max(2000).default(""),
    challengeRatingLabel: z.string().min(1).max(20),
    challengeRatingValue: z.number().nonnegative().max(50),
    experiencePoints: z.number().int().nonnegative().nullable().optional(),
    proficiencyBonus: z.number().int().positive().nullable().optional(),
    traits: z.array(namedEntrySchema).default([]),
    actions: z.array(namedEntrySchema).default([]),
    bonusActions: z.array(namedEntrySchema).default([]),
    reactions: z.array(namedEntrySchema).default([]),
    legendaryActions: z.array(namedEntrySchema).default([]),
    sourceReference: sourceReferenceSchema,
  })
  .strict()
  .superRefine((monster, context) => {
    const fractions: Record<string, number> = { "1/8": 0.125, "1/4": 0.25, "1/2": 0.5 };
    const expected =
      fractions[monster.challengeRatingLabel] ?? Number(monster.challengeRatingLabel);
    if (!Number.isFinite(expected) || expected !== monster.challengeRatingValue) {
      context.addIssue({
        code: "custom",
        path: ["challengeRatingValue"],
        message: "must match challengeRatingLabel",
      });
    }
  });

export const srdConditionSchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(1).max(200),
    description: z.string().min(1).max(20_000),
    sourceReference: sourceReferenceSchema,
  })
  .strict();

export const srdEquipmentSchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(1).max(200),
    category: z.string().min(1).max(100),
    description: z.string().max(20_000).default(""),
    cost: z.string().min(1).max(100).nullable().optional(),
    weight: z.number().nonnegative().nullable().optional(),
    properties: z.array(z.string().min(1).max(200)).default([]),
    sourceReference: sourceReferenceSchema,
  })
  .strict();

export const srdRuleArticleSchema = z
  .object({
    slug: slugSchema,
    title: z.string().min(1).max(200),
    category: z.string().min(1).max(100),
    content: z.string().min(1).max(40_000),
    sourceReference: sourceReferenceSchema,
  })
  .strict();

export const srdDatasetSchema = z.object({
  monsters: z.array(srdMonsterSchema),
  conditions: z.array(srdConditionSchema),
  equipment: z.array(srdEquipmentSchema),
  rules: z.array(srdRuleArticleSchema),
});

export type SrdMonsterInput = z.infer<typeof srdMonsterSchema>;
export type SrdDataset = z.infer<typeof srdDatasetSchema>;
