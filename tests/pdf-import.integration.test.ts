import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "../src/generated/prisma/client";
import { PrismaClient } from "../src/generated/prisma/client";
import { importMonsterCandidate } from "../src/features/pdf-import/candidate-importer";
import { normalizedMonsterName } from "../src/features/pdf-import/monster-data";
import type { CandidateMonsterData } from "../src/features/pdf-import/schemas";

const connectionString =
  process.env.DATABASE_URL ?? "postgresql://dmforge:dmforge@localhost:5432/dmforge?schema=public";
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const importedName = `Ash Cavern Stalker ${suffix}`;
const duplicateName = `Glass Bog Drake ${suffix}`;

function monsterData(name: string): CandidateMonsterData {
  return {
    name,
    size: "Medium",
    type: "monstrosity",
    subtype: null,
    alignment: "neutral evil",
    armorClass: 15,
    armorClassDescription: "natural armor",
    hitPoints: 52,
    hitDice: "8d8 + 16",
    speed: "30 ft., climb 20 ft.",
    walkSpeed: 30,
    flySpeed: null,
    swimSpeed: null,
    climbSpeed: 20,
    burrowSpeed: null,
    hover: false,
    strength: 16,
    dexterity: 14,
    constitution: 15,
    intelligence: 6,
    wisdom: 12,
    charisma: 7,
    savingThrows: {},
    skills: { Stealth: "+4" },
    damageVulnerabilities: [],
    damageResistances: [],
    damageImmunities: [],
    conditionImmunities: [],
    senses: "darkvision 60 ft., passive Perception 13",
    passivePerception: 13,
    languages: "understands Terran",
    challengeRating: "3",
    challengeRatingValue: 3,
    experiencePoints: 700,
    proficiencyBonus: 2,
    traits: [{ name: "Ash Camouflage", description: "Advantage on Stealth checks in ash." }],
    actions: [{ name: "Claw", description: "Melee Weapon Attack: +5 to hit." }],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    lairActions: [],
    regionalEffects: [],
    spellcasting: [],
  };
}

let sourceBookId = "";
let sourceDocumentId = "";
let importJobId = "";
let candidateId = "";
let importedMonsterId = "";
let duplicateMonsterId = "";

describe.sequential("private PDF candidate persistence and import", () => {
  beforeAll(async () => {
    await prisma.$connect();
    const book = await prisma.sourceBook.create({
      data: {
        slug: `fixture-bestiary-${suffix}`,
        title: `Fixture Bestiary ${suffix}`,
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
        sourceType: "PRIVATE",
      },
    });
    sourceBookId = book.id;
    const document = await prisma.sourceDocument.create({
      data: {
        sourceBookId,
        title: book.title,
        originalFilename: "fixture-bestiary.pdf",
        storedFilename: `${suffix}.pdf`,
        storagePath: `documents/${suffix}.pdf`,
        sha256: `fixture-${suffix}`,
        mimeType: "application/pdf",
        processingStatus: "READY",
      },
    });
    sourceDocumentId = document.id;
    const job = await prisma.importJob.create({
      data: {
        sourceDocumentId,
        status: "REVIEW_REQUIRED",
        totalPages: 1,
        processedPages: 1,
        detectedCandidates: 1,
        validCandidates: 1,
      },
    });
    importJobId = job.id;
    const candidate = await prisma.monsterImportCandidate.create({
      data: {
        importJobId,
        sourcePageStart: 1,
        sourcePageEnd: 1,
        extractionMethod: "NATIVE",
        rawText: "Entirely fictional Ash Cavern Stalker fixture text.",
        parsedData: monsterData(importedName) as Prisma.InputJsonValue,
        confidence: 0.98,
        confidenceLevel: "HIGH",
        status: "PARSED",
      },
    });
    candidateId = candidate.id;
  });

  afterAll(async () => {
    await prisma.monster.deleteMany({
      where: { id: { in: [importedMonsterId, duplicateMonsterId].filter(Boolean) } },
    });
    if (sourceDocumentId)
      await prisma.sourceDocument.deleteMany({ where: { id: sourceDocumentId } });
    if (sourceBookId) await prisma.sourceBook.deleteMany({ where: { id: sourceBookId } });
    await prisma.$disconnect();
  });

  it("persists extraction as a candidate before creating a Monster", async () => {
    const candidate = await prisma.monsterImportCandidate.findUniqueOrThrow({
      where: { id: candidateId },
    });
    expect(candidate.status).toBe("PARSED");
    expect(
      await prisma.monster.count({
        where: { normalizedName: normalizedMonsterName(importedName) },
      }),
    ).toBe(0);
  });

  it("imports an approved candidate and preserves book, document, and page provenance", async () => {
    const result = await importMonsterCandidate(prisma, candidateId, monsterData(importedName));
    importedMonsterId = result.monsterId!;
    const monster = await prisma.monster.findUniqueOrThrow({
      where: { id: importedMonsterId },
      include: { sources: true },
    });
    expect(monster.sourceType).toBe("PRIVATE_PDF");
    expect(monster.sources[0]).toMatchObject({
      sourceBookId,
      sourceDocumentId,
      pageStart: 1,
      pageEnd: 1,
      importMethod: "PRIVATE_PDF_NATIVE",
    });
    expect(
      await prisma.monsterImportCandidate.findUniqueOrThrow({ where: { id: candidateId } }),
    ).toMatchObject({ status: "IMPORTED", importedMonsterId });
  });

  it("does not overwrite a possible duplicate without an explicit resolution", async () => {
    const duplicate = await prisma.monster.create({
      data: {
        slug: `glass-bog-drake-${suffix}`,
        normalizedName: normalizedMonsterName(duplicateName),
        name: duplicateName,
        size: "Medium",
        type: "dragon",
        alignment: "unaligned",
        armorClass: 12,
        hitPoints: 99,
        hitDice: "9d8 + 18",
        speed: "30 ft.",
        strength: 12,
        dexterity: 12,
        constitution: 14,
        intelligence: 5,
        wisdom: 10,
        charisma: 6,
        challengeRating: "3",
        challengeRatingValue: 3,
        sourceType: "HOMEBREW",
      },
    });
    duplicateMonsterId = duplicate.id;
    const candidate = await prisma.monsterImportCandidate.create({
      data: {
        importJobId,
        sourcePageStart: 2,
        sourcePageEnd: 2,
        extractionMethod: "OCR",
        rawText: "Entirely fictional duplicate fixture text.",
        parsedData: monsterData(duplicateName) as Prisma.InputJsonValue,
        confidence: 0.91,
        confidenceLevel: "HIGH",
        status: "NEEDS_REVIEW",
        duplicateMonsterId,
      },
    });
    expect(
      (await prisma.monster.findUniqueOrThrow({ where: { id: duplicateMonsterId } })).hitPoints,
    ).toBe(99);
    expect(candidate.status).toBe("NEEDS_REVIEW");

    await importMonsterCandidate(prisma, candidate.id, monsterData(duplicateName), "ADD_SOURCE");
    const unchanged = await prisma.monster.findUniqueOrThrow({
      where: { id: duplicateMonsterId },
      include: { sources: true },
    });
    expect(unchanged.hitPoints).toBe(99);
    expect(unchanged.sources).toHaveLength(1);
  });
});
