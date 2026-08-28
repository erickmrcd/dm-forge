import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { globalSearch } from "../src/features/search/global-search";
import {
  importMagicItemCandidate,
  importSpellCandidate,
} from "../src/features/pdf-import/content-candidate-importer";
import type {
  CandidateMagicItemData,
  CandidateSpellData,
} from "../src/features/pdf-import/schemas";

const suffix = crypto.randomUUID().slice(0, 8);
let bookId = "";
let documentId = "";
let spellJobId = "";
let itemJobId = "";
const spellIds: string[] = [];
const itemIds: string[] = [];

const spell: CandidateSpellData = {
  name: `Ember Step ${suffix}`,
  level: 2,
  school: "CONJURATION",
  castingTime: "1 bonus action",
  range: "Self",
  verbal: true,
  somatic: false,
  material: false,
  materialDescription: null,
  componentSourceText: "V",
  duration: "Instantaneous",
  concentration: false,
  ritual: false,
  description:
    "The caster crosses a short distance in a harmless flash of original fictional embers.",
  higherLevels: null,
  classNames: ["Wizard"],
};
const item: CandidateMagicItemData = {
  name: `Lantern of Quiet Stars ${suffix}`,
  category: "WONDROUS_ITEM",
  rarity: "RARE",
  requiresAttunement: true,
  attunementRequirements: "by a spellcaster",
  description:
    "A fictional silver lantern holds a patient constellation and gives off harmless light.",
};

describe.sequential("spell and magic-item persistence", () => {
  beforeAll(async () => {
    await prisma.$connect();
    const book = await prisma.sourceBook.create({
      data: {
        slug: `typed-content-${suffix}`,
        title: `Typed Content ${suffix}`,
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
        sourceType: "PRIVATE",
      },
    });
    bookId = book.id;
    const document = await prisma.sourceDocument.create({
      data: {
        sourceBookId: book.id,
        title: book.title,
        originalFilename: `typed-${suffix}.pdf`,
        storedFilename: `${suffix}.pdf`,
        storagePath: `documents/${suffix}.pdf`,
        sha256: `typed-${suffix}`.padEnd(64, "0"),
        mimeType: "application/pdf",
      },
    });
    documentId = document.id;
    spellJobId = (
      await prisma.importJob.create({
        data: { sourceDocumentId: document.id, type: "SPELL_PDF", status: "REVIEW_REQUIRED" },
      })
    ).id;
    itemJobId = (
      await prisma.importJob.create({
        data: { sourceDocumentId: document.id, type: "MAGIC_ITEM_PDF", status: "REVIEW_REQUIRED" },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.magicItem.deleteMany({ where: { id: { in: itemIds } } });
    await prisma.spell.deleteMany({ where: { id: { in: spellIds } } });
    if (documentId) await prisma.sourceDocument.deleteMany({ where: { id: documentId } });
    if (bookId) await prisma.sourceBook.deleteMany({ where: { id: bookId } });
    await prisma.$disconnect();
  });

  it("imports a spell with multipage provenance", async () => {
    const candidate = await prisma.spellImportCandidate.create({
      data: {
        importJobId: spellJobId,
        sourcePageStart: 4,
        sourcePageEnd: 5,
        extractionMethod: "HYBRID",
        rawText: spell.description,
        parsedData: spell,
        confidence: 0.97,
        confidenceLevel: "HIGH",
        status: "PARSED",
        parserVersion: "fixture/0.2.2",
      },
    });
    const result = await importSpellCandidate(prisma, candidate.id, spell);
    expect(result.entityId).toBeTruthy();
    spellIds.push(result.entityId!);
    const saved = await prisma.spell.findUniqueOrThrow({
      where: { id: result.entityId! },
      include: { sources: true },
    });
    expect(saved.level).toBe(2);
    expect(saved.school).toBe("CONJURATION");
    expect(saved.sources[0]).toMatchObject({
      sourceBookId: bookId,
      sourceDocumentId: documentId,
      pageStart: 4,
      pageEnd: 5,
      ruleset: "DND_5E_2014",
      importMethod: "PRIVATE_PDF_HYBRID",
    });
  });

  it("never replaces a possible spell duplicate implicitly", async () => {
    const existing = await prisma.spell.create({
      data: {
        slug: `duplicate-spell-${suffix}`,
        normalizedName: `duplicate spell ${suffix}`,
        name: `Duplicate Spell ${suffix}`,
        level: 1,
        school: "ABJURATION",
        castingTime: "1 action",
        range: "Self",
        duration: "1 round",
        description: "Original text remains intact.",
        ruleset: "DND_5E_2014",
      },
    });
    spellIds.push(existing.id);
    const data = { ...spell, name: existing.name };
    const candidate = await prisma.spellImportCandidate.create({
      data: {
        importJobId: spellJobId,
        sourcePageStart: 7,
        sourcePageEnd: 7,
        extractionMethod: "NATIVE",
        rawText: data.description,
        parsedData: data,
        confidence: 0.95,
        confidenceLevel: "HIGH",
        status: "NEEDS_REVIEW",
        duplicateSpellId: existing.id,
      },
    });
    await importSpellCandidate(prisma, candidate.id, data, "ADD_SOURCE");
    expect((await prisma.spell.findUniqueOrThrow({ where: { id: existing.id } })).description).toBe(
      "Original text remains intact.",
    );
    expect(await prisma.spellSource.count({ where: { spellId: existing.id } })).toBe(1);
  });

  it("imports a magic item with attunement provenance", async () => {
    const candidate = await prisma.magicItemImportCandidate.create({
      data: {
        importJobId: itemJobId,
        sourcePageStart: 9,
        sourcePageEnd: 9,
        extractionMethod: "OCR",
        rawText: item.description,
        parsedData: item,
        confidence: 0.94,
        confidenceLevel: "HIGH",
        status: "PARSED",
        parserVersion: "fixture/0.2.2",
      },
    });
    const result = await importMagicItemCandidate(prisma, candidate.id, item);
    expect(result.entityId).toBeTruthy();
    itemIds.push(result.entityId!);
    const saved = await prisma.magicItem.findUniqueOrThrow({
      where: { id: result.entityId! },
      include: { sources: true },
    });
    expect(saved).toMatchObject({
      category: "WONDROUS_ITEM",
      rarity: "RARE",
      requiresAttunement: true,
    });
    expect(saved.sources[0]).toMatchObject({ pageStart: 9, importMethod: "PRIVATE_PDF_OCR" });
  });

  it("never replaces a possible magic-item duplicate implicitly", async () => {
    const existing = await prisma.magicItem.create({
      data: {
        slug: `duplicate-item-${suffix}`,
        normalizedName: `duplicate item ${suffix}`,
        name: `Duplicate Item ${suffix}`,
        category: "RING",
        rarity: "UNCOMMON",
        description: "Original item text remains intact.",
        ruleset: "DND_5E_2014",
      },
    });
    itemIds.push(existing.id);
    const data = { ...item, name: existing.name };
    const candidate = await prisma.magicItemImportCandidate.create({
      data: {
        importJobId: itemJobId,
        sourcePageStart: 11,
        sourcePageEnd: 11,
        extractionMethod: "NATIVE",
        rawText: data.description,
        parsedData: data,
        confidence: 0.95,
        confidenceLevel: "HIGH",
        status: "NEEDS_REVIEW",
        duplicateMagicItemId: existing.id,
      },
    });
    await importMagicItemCandidate(prisma, candidate.id, data, "ADD_SOURCE");
    expect(
      (await prisma.magicItem.findUniqueOrThrow({ where: { id: existing.id } })).description,
    ).toBe("Original item text remains intact.");
    expect(await prisma.magicItemSource.count({ where: { magicItemId: existing.id } })).toBe(1);
  });

  it("returns spells and magic items from global search", async () => {
    const spellResults = await globalSearch(spell.name, prisma);
    expect(spellResults).toContainEqual(
      expect.objectContaining({ name: spell.name, type: "Spell" }),
    );
    const itemResults = await globalSearch(item.name, prisma);
    expect(itemResults).toContainEqual(
      expect.objectContaining({ name: item.name, type: "Magic Item" }),
    );
  });
});
