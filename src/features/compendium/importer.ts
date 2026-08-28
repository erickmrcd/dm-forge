import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  srdConditionSchema,
  srdEquipmentSchema,
  srdMonsterSchema,
  srdRuleArticleSchema,
  type SrdDataset,
  type SrdMonsterInput,
} from "./schemas";
import { normalizedMonsterName } from "../pdf-import/monster-data";
import { resolveAppPaths } from "../../lib/app-paths";

export type SrdImportSummary = {
  monsters: number;
  conditions: number;
  equipment: number;
  rules: number;
};

export class SrdValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SrdValidationError";
  }
}

async function readCollection<T>(
  directory: string,
  filename: string,
  schema: {
    safeParse: (
      value: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } };
  },
): Promise<T[]> {
  const filePath = path.join(directory, filename);
  let value: unknown;
  try {
    value = JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SrdValidationError(`${filename}: could not read valid JSON (${detail})`);
  }
  if (!Array.isArray(value)) {
    throw new SrdValidationError(`${filename}: expected a JSON array`);
  }

  const parsed: T[] = [];
  for (const [index, item] of value.entries()) {
    const result = schema.safeParse(item);
    if (!result.success) {
      const detail = result.error.issues
        .map((issue) => `${issue.path.join(".") || "entry"}: ${issue.message}`)
        .join("; ");
      throw new SrdValidationError(`${filename}[${index}]: ${detail}`);
    }
    parsed.push(result.data);
  }
  return parsed;
}

export async function readSrdDataset(directory = resolveAppPaths().srdData): Promise<SrdDataset> {
  const [monsters, conditions, equipment, rules] = await Promise.all([
    readCollection(directory, "monsters.json", srdMonsterSchema),
    readCollection(directory, "conditions.json", srdConditionSchema),
    readCollection(directory, "equipment.json", srdEquipmentSchema),
    readCollection(directory, "rules.json", srdRuleArticleSchema),
  ]);
  return { monsters, conditions, equipment, rules };
}

function speedDescription(monster: SrdMonsterInput): string {
  const values = [
    monster.speeds.walk === undefined ? null : `${monster.speeds.walk} ft.`,
    monster.speeds.fly === undefined
      ? null
      : `fly ${monster.speeds.fly} ft.${monster.speeds.hover ? " (hover)" : ""}`,
    monster.speeds.swim === undefined ? null : `swim ${monster.speeds.swim} ft.`,
    monster.speeds.climb === undefined ? null : `climb ${monster.speeds.climb} ft.`,
    monster.speeds.burrow === undefined ? null : `burrow ${monster.speeds.burrow} ft.`,
  ].filter(Boolean);
  return values.join(", ");
}

function monsterData(monster: SrdMonsterInput) {
  return {
    slug: monster.slug,
    normalizedName: normalizedMonsterName(monster.name),
    name: monster.name,
    size: monster.size,
    type: monster.type,
    subtype: monster.subtype ?? null,
    alignment: monster.alignment,
    armorClass: monster.armorClass,
    armorClassDescription: monster.armorClassDescription ?? null,
    hitPoints: monster.hitPoints,
    hitDice: monster.hitDice,
    speed: speedDescription(monster),
    walkSpeed: monster.speeds.walk ?? null,
    flySpeed: monster.speeds.fly ?? null,
    swimSpeed: monster.speeds.swim ?? null,
    climbSpeed: monster.speeds.climb ?? null,
    burrowSpeed: monster.speeds.burrow ?? null,
    hover: monster.speeds.hover,
    strength: monster.strength,
    dexterity: monster.dexterity,
    constitution: monster.constitution,
    intelligence: monster.intelligence,
    wisdom: monster.wisdom,
    charisma: monster.charisma,
    savingThrows: monster.savingThrows,
    skills: monster.skills,
    damageVulnerabilities: monster.damageVulnerabilities,
    damageResistances: monster.damageResistances,
    damageImmunities: monster.damageImmunities,
    conditionImmunities: monster.conditionImmunities,
    senses: monster.senses,
    passivePerception: monster.passivePerception ?? null,
    languages: monster.languages,
    challengeRating: monster.challengeRatingLabel,
    challengeRatingValue: monster.challengeRatingValue,
    experiencePoints: monster.experiencePoints ?? null,
    proficiencyBonus: monster.proficiencyBonus ?? null,
    traits: monster.traits,
    actions: monster.actions,
    bonusActions: monster.bonusActions,
    reactions: monster.reactions,
    legendaryActions: monster.legendaryActions,
    sourceType: "SRD_5_1" as const,
    ruleset: "DND_5E_2014" as const,
    sourceReference: monster.sourceReference,
    notes: "",
  };
}

export async function importSrdDataset(
  client: PrismaClient,
  dataset: SrdDataset,
): Promise<SrdImportSummary> {
  return client.$transaction(async (transaction) => {
    const sourceBook = await transaction.sourceBook.upsert({
      where: { slug: "srd-5-1" },
      create: {
        slug: "srd-5-1",
        title: "SRD 5.1",
        shortName: "SRD 5.1",
        publisher: "Wizards of the Coast",
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
        sourceType: "SRD",
        notes: "Creative Commons Attribution 4.0 source dataset.",
      },
      update: {
        title: "SRD 5.1",
        shortName: "SRD 5.1",
        publisher: "Wizards of the Coast",
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
        sourceType: "SRD",
      },
    });
    const [conflictingMonster, conflictingCondition, conflictingEquipment, conflictingRule] =
      await Promise.all([
        transaction.monster.findFirst({
          where: {
            slug: { in: dataset.monsters.map((item) => item.slug) },
            sourceType: { not: "SRD_5_1" },
          },
          select: { slug: true },
        }),
        transaction.condition.findFirst({
          where: {
            slug: { in: dataset.conditions.map((item) => item.slug) },
            sourceType: { not: "SRD_5_1" },
          },
          select: { slug: true },
        }),
        transaction.equipment.findFirst({
          where: {
            slug: { in: dataset.equipment.map((item) => item.slug) },
            sourceType: { not: "SRD_5_1" },
          },
          select: { slug: true },
        }),
        transaction.ruleArticle.findFirst({
          where: {
            slug: { in: dataset.rules.map((item) => item.slug) },
            sourceType: { not: "SRD_5_1" },
          },
          select: { slug: true },
        }),
      ]);
    const conflict = [
      conflictingMonster && { type: "monster", slug: conflictingMonster.slug },
      conflictingCondition && { type: "condition", slug: conflictingCondition.slug },
      conflictingEquipment && { type: "equipment", slug: conflictingEquipment.slug },
      conflictingRule && { type: "rule", slug: conflictingRule.slug },
    ].find((item) => item !== null);
    if (conflict) {
      throw new Error(
        `Cannot import SRD ${conflict.type} “${conflict.slug}”: that slug belongs to homebrew content.`,
      );
    }

    for (const monster of dataset.monsters) {
      const data = monsterData(monster);
      const imported = await transaction.monster.upsert({
        where: { slug: monster.slug },
        create: data,
        update: data,
      });
      const source = await transaction.monsterSource.findFirst({
        where: {
          monsterId: imported.id,
          sourceBookId: sourceBook.id,
          sourceDocumentId: null,
          importMethod: "SRD",
        },
        select: { id: true },
      });
      if (!source) {
        await transaction.monsterSource.create({
          data: {
            monsterId: imported.id,
            sourceBookId: sourceBook.id,
            ruleset: "DND_5E_2014",
            importMethod: "SRD",
          },
        });
      }
    }
    for (const condition of dataset.conditions) {
      const data = { ...condition, sourceType: "SRD_5_1" as const };
      await transaction.condition.upsert({
        where: { slug: condition.slug },
        create: data,
        update: data,
      });
    }
    for (const item of dataset.equipment) {
      const data = {
        ...item,
        weight: item.weight ?? null,
        cost: item.cost ?? null,
        sourceType: "SRD_5_1" as const,
      };
      await transaction.equipment.upsert({
        where: { slug: item.slug },
        create: data,
        update: data,
      });
    }
    for (const article of dataset.rules) {
      const data = { ...article, sourceType: "SRD_5_1" as const };
      await transaction.ruleArticle.upsert({
        where: { slug: article.slug },
        create: data,
        update: data,
      });
    }

    return {
      monsters: dataset.monsters.length,
      conditions: dataset.conditions.length,
      equipment: dataset.equipment.length,
      rules: dataset.rules.length,
    };
  });
}
