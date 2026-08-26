import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const connectionString =
  process.env.DATABASE_URL ?? "postgresql://dmforge:dmforge@localhost:5432/dmforge?schema=public";
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const marker = `DM Forge test ${Date.now()}`;

let campaignId = "";
let adventureId = "";
let chapterId = "";
let sceneId = "";
let npcId = "";
let monsterId = "";

describe.sequential("DM Forge persistence", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (campaignId) {
      await prisma.campaign.deleteMany({ where: { id: campaignId } });
    }
    if (monsterId) {
      await prisma.monster.deleteMany({ where: { id: monsterId } });
    }
    await prisma.$disconnect();
  });

  it("creates a Campaign", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: marker, description: "Integration test campaign" },
    });
    campaignId = campaign.id;
    expect(campaign.name).toBe(marker);
  });

  it("associates an Adventure with its Campaign", async () => {
    const adventure = await prisma.adventure.create({
      data: {
        campaignId,
        name: `${marker} adventure`,
        status: "DRAFT",
      },
      include: { campaign: true },
    });
    adventureId = adventure.id;
    expect(adventure.campaign.id).toBe(campaignId);
  });

  it("associates a Scene with its Chapter", async () => {
    const chapter = await prisma.chapter.create({
      data: { adventureId, title: `${marker} chapter`, order: 1 },
    });
    chapterId = chapter.id;
    const scene = await prisma.scene.create({
      data: { chapterId, title: `${marker} scene`, order: 1 },
      include: { chapter: true },
    });
    sceneId = scene.id;
    expect(scene.chapter.id).toBe(chapterId);
  });

  it("links one NPC to a Scene without duplicating it", async () => {
    const npc = await prisma.npc.create({
      data: { campaignId, name: `${marker} NPC` },
    });
    npcId = npc.id;
    const scene = await prisma.scene.update({
      where: { id: sceneId },
      data: { npcs: { connect: { id: npcId } } },
      include: { npcs: true },
    });
    expect(scene.npcs).toHaveLength(1);
    expect(scene.npcs[0]?.id).toBe(npcId);
    expect(await prisma.npc.count({ where: { id: npcId } })).toBe(1);
  });

  it("creates an Encounter with a Monster participant", async () => {
    const monster = await prisma.monster.create({
      data: {
        slug: `${marker.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-monster`,
        name: `${marker} monster`,
        size: "Medium",
        type: "construct",
        alignment: "unaligned",
        armorClass: 14,
        hitPoints: 30,
        hitDice: "4d8 + 12",
        speed: "30 ft.",
        strength: 14,
        dexterity: 10,
        constitution: 16,
        intelligence: 5,
        wisdom: 10,
        charisma: 5,
        challengeRating: "2",
        challengeRatingValue: 2,
        experiencePoints: 450,
      },
    });
    monsterId = monster.id;
    const encounter = await prisma.encounter.create({
      data: {
        adventureId,
        name: `${marker} encounter`,
        monsters: { create: { monsterId, quantity: 2 } },
      },
      include: { monsters: { include: { monster: true } } },
    });
    expect(encounter.monsters[0]?.quantity).toBe(2);
    expect(encounter.monsters[0]?.monster.id).toBe(monsterId);
  });

  it("creates a Puzzle with ordered clues", async () => {
    const puzzle = await prisma.puzzle.create({
      data: {
        adventureId,
        name: `${marker} puzzle`,
        solution: "A test solution",
        clues: {
          create: [
            { text: "Visible clue", visibility: "OBVIOUS", order: 1 },
            {
              text: "Hidden clue",
              difficultyClass: 14,
              skill: "Investigation",
              visibility: "HIDDEN",
              order: 2,
            },
          ],
        },
      },
      include: { clues: { orderBy: { order: "asc" } } },
    });
    expect(puzzle.clues).toHaveLength(2);
    expect(puzzle.clues[1]).toMatchObject({ difficultyClass: 14, skill: "Investigation" });
  });
});
