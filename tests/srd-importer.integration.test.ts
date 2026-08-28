import "dotenv/config";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/generated/prisma/client";
import { globalSearch } from "../src/features/search/global-search";
import {
  importSrdDataset,
  readSrdDataset,
  SrdValidationError,
} from "../src/features/compendium/importer";
import type { SrdDataset } from "../src/features/compendium/schemas";

const connectionString =
  process.env.DATABASE_URL ?? "postgresql://dmforge:dmforge@localhost:5432/dmforge?schema=public";
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const marker = `SRD importer test ${suffix}`;
const slugs = {
  monster: `srd-importer-monster-${suffix}`,
  condition: `srd-importer-condition-${suffix}`,
  equipment: `srd-importer-equipment-${suffix}`,
  rule: `srd-importer-rule-${suffix}`,
};

let dataset: SrdDataset;
let campaignId = "";
let adventureId = "";

describe.sequential("SRD 5.1 importer and integrations", () => {
  beforeAll(async () => {
    await prisma.$connect();
    const source = await readSrdDataset();
    dataset = {
      monsters: [{ ...source.monsters[0]!, slug: slugs.monster, name: `${marker} Monster` }],
      conditions: [
        { ...source.conditions[0]!, slug: slugs.condition, name: `${marker} Condition` },
      ],
      equipment: [{ ...source.equipment[0]!, slug: slugs.equipment, name: `${marker} Equipment` }],
      rules: [{ ...source.rules[0]!, slug: slugs.rule, title: `${marker} Rule` }],
    };
  });

  afterAll(async () => {
    if (campaignId) await prisma.campaign.deleteMany({ where: { id: campaignId } });
    await prisma.condition.deleteMany({ where: { slug: slugs.condition } });
    await prisma.equipment.deleteMany({ where: { slug: slugs.equipment } });
    await prisma.ruleArticle.deleteMany({ where: { slug: slugs.rule } });
    await prisma.monster.deleteMany({ where: { slug: slugs.monster } });
    await prisma.$disconnect();
  });

  it("imports a valid, normalized dataset", async () => {
    const summary = await importSrdDataset(prisma, dataset);
    expect(summary).toEqual({ monsters: 1, conditions: 1, equipment: 1, rules: 1 });

    const monster = await prisma.monster.findUniqueOrThrow({ where: { slug: slugs.monster } });
    expect(monster).toMatchObject({
      sourceType: "SRD_5_1",
      sourceReference: dataset.monsters[0]!.sourceReference,
    });
    expect(Number(monster.challengeRatingValue)).toBe(dataset.monsters[0]!.challengeRatingValue);
    expect(
      await prisma.monsterSource.count({
        where: { monsterId: monster.id, sourceBook: { slug: "srd-5-1" }, importMethod: "SRD" },
      }),
    ).toBe(1);
  });

  it("is idempotent when the same dataset is imported twice", async () => {
    await importSrdDataset(prisma, dataset);
    await importSrdDataset(prisma, dataset);

    const [monsters, conditions, equipment, rules] = await Promise.all([
      prisma.monster.count({ where: { slug: slugs.monster } }),
      prisma.condition.count({ where: { slug: slugs.condition } }),
      prisma.equipment.count({ where: { slug: slugs.equipment } }),
      prisma.ruleArticle.count({ where: { slug: slugs.rule } }),
    ]);
    expect({ monsters, conditions, equipment, rules }).toEqual({
      monsters: 1,
      conditions: 1,
      equipment: 1,
      rules: 1,
    });
    const monster = await prisma.monster.findUniqueOrThrow({ where: { slug: slugs.monster } });
    expect(
      await prisma.monsterSource.count({
        where: { monsterId: monster.id, sourceBook: { slug: "srd-5-1" }, importMethod: "SRD" },
      }),
    ).toBe(1);
  });

  it("rejects invalid source JSON before writing to the database", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "dm-forge-srd-invalid-"));
    try {
      await Promise.all([
        writeFile(path.join(directory, "monsters.json"), JSON.stringify([{ slug: "Not valid" }])),
        writeFile(path.join(directory, "conditions.json"), "[]"),
        writeFile(path.join(directory, "equipment.json"), "[]"),
        writeFile(path.join(directory, "rules.json"), "[]"),
      ]);
      await expect(readSrdDataset(directory)).rejects.toBeInstanceOf(SrdValidationError);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("uses an SRD monster as an NPC base statblock", async () => {
    const campaign = await prisma.campaign.create({ data: { name: `${marker} Campaign` } });
    campaignId = campaign.id;
    const adventure = await prisma.adventure.create({
      data: { campaignId, name: `${marker} Adventure` },
    });
    adventureId = adventure.id;
    const monster = await prisma.monster.findUniqueOrThrow({ where: { slug: slugs.monster } });
    const npc = await prisma.npc.create({
      data: { campaignId, name: `${marker} NPC`, baseMonsterId: monster.id },
      include: { baseMonster: true },
    });
    expect(npc.baseMonster?.sourceType).toBe("SRD_5_1");
    expect(npc.baseMonster?.slug).toBe(slugs.monster);
  });

  it("adds an SRD monster to an Encounter", async () => {
    const monster = await prisma.monster.findUniqueOrThrow({ where: { slug: slugs.monster } });
    const encounter = await prisma.encounter.create({
      data: {
        adventureId,
        name: `${marker} Encounter`,
        monsters: { create: { monsterId: monster.id, quantity: 3 } },
      },
      include: { monsters: { include: { monster: true } } },
    });
    expect(encounter.monsters[0]).toMatchObject({ quantity: 3 });
    expect(encounter.monsters[0]?.monster.sourceType).toBe("SRD_5_1");
  });

  it("returns every compendium entity from global search", async () => {
    const results = await globalSearch(marker, prisma);
    expect(results.map((result) => result.type)).toEqual(
      expect.arrayContaining(["Monster · SRD 5.1", "Condition", "Equipment", "Rule"]),
    );
    expect(results.find((result) => result.type === "Monster · SRD 5.1")?.href).toBe(
      `/compendium/monsters/${slugs.monster}`,
    );
  });
});
