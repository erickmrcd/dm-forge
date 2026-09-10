import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "../src/generated/prisma/client";
import { prisma } from "../src/lib/prisma";
import { globalSearch } from "../src/features/search/global-search";
import {
  importBackgroundCandidate,
  importSpeciesCandidate,
} from "../src/features/pdf-import/species-background-importer";
import type {
  CandidateBackgroundData,
  CandidateSpeciesData,
} from "../src/features/pdf-import/schemas";

const suffix = crypto.randomUUID().slice(0, 8);
const bookIds: string[] = [];
const documentIds: string[] = [];
const jobIds: string[] = [];
const speciesIds: string[] = [];
const backgroundIds: string[] = [];
let featId = "";

const emberkin: CandidateSpeciesData = {
  candidateKind: "SPECIES",
  name: `Emberkin ${suffix}`,
  description: "A wholly fictional Species shaped by warm volcanic winds.",
  sourceEntityTerm: "Race",
  size: "MEDIUM",
  sizeOptions: ["MEDIUM"],
  sizeSourceText: "Medium",
  speed: "30 ft.",
  walkSpeed: 30,
  flySpeed: null,
  swimSpeed: null,
  climbSpeed: null,
  creatureType: "Humanoid",
  typicalAlignment: null,
  ageDescription: null,
  languages: ["Common", "Ignan"],
  languageChoiceCount: null,
  languageChoiceDescription: null,
  abilityScoreBonuses: [
    { ability: "STRENGTH", bonus: 2 },
    { ability: "CONSTITUTION", bonus: 1 },
  ],
  abilityScoreSourceText: "+2 Strength, +1 Constitution",
  traits: [
    {
      name: "Ashborn Resilience",
      description: "You remain steady in harmless ash.",
      order: 0,
      pageStart: 14,
      pageEnd: 14,
    },
    {
      name: "Ember Sight",
      description: "You notice warm silhouettes through light smoke.",
      order: 1,
      pageStart: 14,
      pageEnd: 15,
    },
  ],
  variants: [
    {
      name: `Volcanic Emberkin ${suffix}`,
      variantType: "VARIANT",
      sourceEntityTerm: "Variant",
      description: "A fictional volcanic adaptation.",
      abilityScoreBonuses: [],
      abilityScoreSourceText: null,
      pageStart: 16,
      pageEnd: 17,
      traits: [
        {
          name: "Lava Surefootedness",
          description: "You keep your footing on warm stone.",
          order: 0,
          pageStart: 16,
          pageEnd: 17,
        },
      ],
    },
  ],
};

const ruinCartographer: CandidateBackgroundData = {
  name: `Ruin Cartographer ${suffix}`,
  description: "A fictional surveyor of forgotten roads.",
  skillProficiencies: ["Investigation", "Survival"],
  toolProficiencies: ["Cartographer's Tools"],
  languages: [],
  languageChoiceCount: 1,
  languageChoiceDescription: "One language of your choice",
  equipmentDescription: "Charcoal, vellum, measuring cord, and a map tube.",
  equipmentEntries: [],
  startingGold: null,
  abilityScoreOptions: [],
  originFeatText: `Patient Listener ${suffix}`,
  features: [
    {
      name: "Forgotten Roads",
      description: "You reconstruct a recently collapsed route from careful measurements.",
      order: 0,
      pageStart: 42,
      pageEnd: 42,
    },
  ],
  characteristicTables: [
    {
      type: "PERSONALITY_TRAIT",
      title: "Personality Traits",
      dieExpression: "d8",
      entries: [
        { roll: 1, text: "I measure a doorway before admiring it." },
        { roll: 2, text: "I sketch every crossroads from three angles." },
      ],
      order: 0,
    },
    {
      type: "IDEAL",
      title: "Ideals",
      dieExpression: "d6",
      entries: [{ roll: 1, text: "Preservation. Remembered routes save travelers." }],
      order: 1,
    },
    {
      type: "BOND",
      title: "Bonds",
      dieExpression: "d6",
      entries: [{ roll: 1, text: "I carry my mentor's unfinished chart." }],
      order: 2,
    },
    {
      type: "FLAW",
      title: "Flaws",
      dieExpression: "d6",
      entries: [{ roll: 1, text: "I trust neat maps more than nervous witnesses." }],
      order: 3,
    },
  ],
};

async function createSource(label: string) {
  const book = await prisma.sourceBook.create({
    data: {
      slug: `${label}-${suffix}`,
      title: `${label} ${suffix}`,
      ruleset: "DND_5E_2014",
      language: "ENGLISH",
      sourceType: "PRIVATE",
    },
  });
  bookIds.push(book.id);
  const document = await prisma.sourceDocument.create({
    data: {
      sourceBookId: book.id,
      title: book.title,
      originalFilename: `${label}.pdf`,
      storedFilename: `${label}-${suffix}.pdf`,
      storagePath: `documents/${label}-${suffix}.pdf`,
      sha256: `${label}-${suffix}`,
      mimeType: "application/pdf",
    },
  });
  documentIds.push(document.id);
  return { book, document };
}

describe.sequential("Species and Background persistence", () => {
  let speciesJobId = "";
  let backgroundJobId = "";
  let supplementJobId = "";
  let supplementBackgroundJobId = "";

  beforeAll(async () => {
    await prisma.$connect();
    const primary = await createSource("species-background-guide");
    const supplement = await createSource("species-supplement");
    const speciesJob = await prisma.importJob.create({
      data: {
        sourceDocumentId: primary.document.id,
        type: "SPECIES_PDF",
        status: "REVIEW_REQUIRED",
      },
    });
    const backgroundJob = await prisma.importJob.create({
      data: {
        sourceDocumentId: primary.document.id,
        type: "BACKGROUND_PDF",
        status: "REVIEW_REQUIRED",
      },
    });
    const supplementJob = await prisma.importJob.create({
      data: {
        sourceDocumentId: supplement.document.id,
        type: "SPECIES_PDF",
        status: "REVIEW_REQUIRED",
      },
    });
    const supplementBackgroundJob = await prisma.importJob.create({
      data: {
        sourceDocumentId: supplement.document.id,
        type: "BACKGROUND_PDF",
        status: "REVIEW_REQUIRED",
      },
    });
    speciesJobId = speciesJob.id;
    backgroundJobId = backgroundJob.id;
    supplementJobId = supplementJob.id;
    supplementBackgroundJobId = supplementBackgroundJob.id;
    jobIds.push(speciesJob.id, backgroundJob.id, supplementJob.id, supplementBackgroundJob.id);
    featId = (
      await prisma.feat.create({
        data: {
          slug: `patient-listener-${suffix}`,
          normalizedName: `patient listener ${suffix}`,
          name: `Patient Listener ${suffix}`,
          description: "A fictional listening feat.",
          sourceType: "HOMEBREW",
          ruleset: "DND_5E_2014",
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.backgroundFeature.deleteMany({ where: { backgroundId: { in: backgroundIds } } });
    await prisma.backgroundCharacteristicTable.deleteMany({
      where: { backgroundId: { in: backgroundIds } },
    });
    await prisma.backgroundSource.deleteMany({ where: { backgroundId: { in: backgroundIds } } });
    await prisma.background.deleteMany({ where: { id: { in: backgroundIds } } });
    await prisma.speciesVariantTrait.deleteMany({
      where: { speciesVariant: { speciesId: { in: speciesIds } } },
    });
    await prisma.speciesVariantSource.deleteMany({
      where: { speciesVariant: { speciesId: { in: speciesIds } } },
    });
    await prisma.speciesVariant.deleteMany({ where: { speciesId: { in: speciesIds } } });
    await prisma.speciesTrait.deleteMany({ where: { speciesId: { in: speciesIds } } });
    await prisma.speciesSource.deleteMany({ where: { speciesId: { in: speciesIds } } });
    await prisma.species.deleteMany({ where: { id: { in: speciesIds } } });
    if (featId) await prisma.feat.deleteMany({ where: { id: featId } });
    await prisma.importJob.deleteMany({ where: { id: { in: jobIds } } });
    await prisma.sourceDocument.deleteMany({ where: { id: { in: documentIds } } });
    await prisma.sourceBook.deleteMany({ where: { id: { in: bookIds } } });
    await prisma.$disconnect();
  });

  it("imports Species, traits, Variant hierarchy, and granular provenance atomically", async () => {
    const candidate = await prisma.speciesImportCandidate.create({
      data: {
        importJobId: speciesJobId,
        candidateKind: "SPECIES",
        sourcePageStart: 14,
        sourcePageEnd: 17,
        extractionMethod: "HYBRID",
        rawText: "fictional Emberkin source",
        parsedData: emberkin as Prisma.InputJsonValue,
        confidence: 0.94,
        confidenceLevel: "HIGH",
        status: "PARSED",
      },
    });
    const result = await importSpeciesCandidate(prisma, candidate.id, emberkin);
    speciesIds.push(result.entityId!);
    const saved = await prisma.species.findUniqueOrThrow({
      where: { id: result.entityId! },
      include: {
        traits: true,
        variants: { include: { traits: true, sources: true } },
        sources: true,
      },
    });
    expect(saved).toMatchObject({
      name: emberkin.name,
      sourceEntityTerm: "Race",
      size: "MEDIUM",
      walkSpeed: 30,
      languages: ["Common", "Ignan"],
    });
    expect(saved.traits).toHaveLength(2);
    expect(saved.traits[1]).toMatchObject({ pageStart: 14, pageEnd: 15 });
    expect(saved.variants).toHaveLength(1);
    expect(saved.variants[0]?.traits).toHaveLength(1);
    expect(saved.sources[0]).toMatchObject({ pageStart: 14, pageEnd: 17 });
  });

  it("imports a standalone Variant without updating its parent Species", async () => {
    const parentId = speciesIds[0]!;
    const before = await prisma.species.findUniqueOrThrow({ where: { id: parentId } });
    const data: CandidateSpeciesData = {
      candidateKind: "VARIANT",
      parentSpeciesName: before.name,
      variant: {
        name: `Ashland Emberkin ${suffix}`,
        variantType: "SUBRACE",
        sourceEntityTerm: "Subrace",
        description: "A standalone fictional supplement Variant.",
        abilityScoreBonuses: [],
        abilityScoreSourceText: null,
        pageStart: 5,
        pageEnd: 6,
        traits: [
          {
            name: "Drywind Step",
            description: "You cross harmless dust without losing your path.",
            order: 0,
            pageStart: 5,
            pageEnd: 6,
          },
        ],
      },
    };
    const candidate = await prisma.speciesImportCandidate.create({
      data: {
        importJobId: supplementJobId,
        candidateKind: "VARIANT",
        sourcePageStart: 5,
        sourcePageEnd: 6,
        extractionMethod: "NATIVE",
        rawText: "standalone Variant",
        parsedData: data as Prisma.InputJsonValue,
        confidence: 0.93,
        confidenceLevel: "HIGH",
        status: "PARSED",
        matchedParentSpeciesId: parentId,
      },
    });
    const imported = await importSpeciesCandidate(
      prisma,
      candidate.id,
      data,
      "KEEP_SEPARATE",
      parentId,
    );
    const variant = await prisma.speciesVariant.findUniqueOrThrow({
      where: { id: imported.entityId! },
      include: { traits: true, sources: true },
    });
    expect(variant.speciesId).toBe(parentId);
    expect(variant.sources[0]?.pageStart).toBe(5);
    expect((await prisma.species.findUniqueOrThrow({ where: { id: parentId } })).updatedAt).toEqual(
      before.updatedAt,
    );
  });

  it("imports a Background with feature, tables, Origin Feat match, provenance, and search", async () => {
    const candidate = await prisma.backgroundImportCandidate.create({
      data: {
        importJobId: backgroundJobId,
        sourcePageStart: 42,
        sourcePageEnd: 43,
        extractionMethod: "OCR",
        rawText: "fictional Ruin Cartographer source",
        parsedData: ruinCartographer as Prisma.InputJsonValue,
        confidence: 0.92,
        confidenceLevel: "HIGH",
        status: "PARSED",
      },
    });
    const result = await importBackgroundCandidate(prisma, candidate.id, ruinCartographer);
    backgroundIds.push(result.entityId!);
    const saved = await prisma.background.findUniqueOrThrow({
      where: { id: result.entityId! },
      include: { features: true, characteristicTables: true, sources: true },
    });
    expect(saved.originFeatId).toBe(featId);
    expect(saved.features[0]).toMatchObject({ name: "Forgotten Roads", pageStart: 42 });
    expect(saved.characteristicTables.map((table) => table.type)).toEqual([
      "PERSONALITY_TRAIT",
      "IDEAL",
      "BOND",
      "FLAW",
    ]);
    expect(saved.sources[0]).toMatchObject({ pageStart: 42, pageEnd: 43 });
    const results = await globalSearch(suffix, prisma);
    expect(results.map((item) => item.type)).toEqual(
      expect.arrayContaining(["Species", "Background"]),
    );
  });

  it("preserves an unresolved Origin Feat as text without creating a Feat", async () => {
    const data = {
      ...ruinCartographer,
      name: `Night Beacon Courier ${suffix}`,
      originFeatText: `Missing Origin Feat ${suffix}`,
      features: [],
      characteristicTables: [],
      abilityScoreOptions: ["DEXTERITY", "INTELLIGENCE", "WISDOM"],
    } satisfies CandidateBackgroundData;
    const candidate = await prisma.backgroundImportCandidate.create({
      data: {
        importJobId: backgroundJobId,
        sourcePageStart: 50,
        sourcePageEnd: 50,
        extractionMethod: "NATIVE",
        rawText: "fictional 2024 Background",
        parsedData: data as Prisma.InputJsonValue,
        confidence: 0.88,
        confidenceLevel: "MEDIUM",
        status: "NEEDS_REVIEW",
      },
    });
    const result = await importBackgroundCandidate(prisma, candidate.id, data);
    backgroundIds.push(result.entityId!);
    const saved = await prisma.background.findUniqueOrThrow({ where: { id: result.entityId! } });
    expect(saved.originFeatId).toBeNull();
    expect(saved.originFeatText).toBe(data.originFeatText);
    expect(
      await prisma.feat.count({ where: { normalizedName: `missing origin feat ${suffix}` } }),
    ).toBe(0);
  });

  it("handles Species and Background duplicates by adding provenance without overwriting", async () => {
    const speciesId = speciesIds[0]!;
    const backgroundId = backgroundIds[0]!;
    const beforeSpecies = await prisma.species.findUniqueOrThrow({ where: { id: speciesId } });
    const beforeBackground = await prisma.background.findUniqueOrThrow({
      where: { id: backgroundId },
    });
    const duplicateSpeciesData: CandidateSpeciesData = {
      ...emberkin,
      traits:
        emberkin.candidateKind === "SPECIES"
          ? emberkin.traits.map((trait) => ({ ...trait, pageStart: 8, pageEnd: 8 }))
          : [],
      variants:
        emberkin.candidateKind === "SPECIES"
          ? emberkin.variants.map((variant) => ({
              ...variant,
              pageStart: 9,
              pageEnd: 9,
              traits: variant.traits.map((trait) => ({ ...trait, pageStart: 9, pageEnd: 9 })),
            }))
          : [],
    };
    const duplicateBackgroundData: CandidateBackgroundData = {
      ...ruinCartographer,
      features: ruinCartographer.features.map((feature) => ({
        ...feature,
        pageStart: 12,
        pageEnd: 12,
      })),
    };
    const speciesCandidate = await prisma.speciesImportCandidate.create({
      data: {
        importJobId: supplementJobId,
        candidateKind: "SPECIES",
        sourcePageStart: 8,
        sourcePageEnd: 9,
        extractionMethod: "NATIVE",
        rawText: "duplicate Species source",
        parsedData: duplicateSpeciesData as Prisma.InputJsonValue,
        confidence: 0.95,
        confidenceLevel: "HIGH",
        status: "NEEDS_REVIEW",
        duplicateSpeciesId: speciesId,
      },
    });
    const backgroundCandidate = await prisma.backgroundImportCandidate.create({
      data: {
        importJobId: supplementBackgroundJobId,
        sourcePageStart: 12,
        sourcePageEnd: 13,
        extractionMethod: "NATIVE",
        rawText: "duplicate Background source",
        parsedData: duplicateBackgroundData as Prisma.InputJsonValue,
        confidence: 0.95,
        confidenceLevel: "HIGH",
        status: "NEEDS_REVIEW",
        duplicateBackgroundId: backgroundId,
      },
    });
    await importSpeciesCandidate(prisma, speciesCandidate.id, duplicateSpeciesData, "ADD_SOURCE");
    await importBackgroundCandidate(
      prisma,
      backgroundCandidate.id,
      duplicateBackgroundData,
      "ADD_SOURCE",
    );
    expect(await prisma.speciesSource.count({ where: { speciesId } })).toBe(2);
    expect(await prisma.backgroundSource.count({ where: { backgroundId } })).toBe(2);
    expect(
      (await prisma.species.findUniqueOrThrow({ where: { id: speciesId } })).updatedAt,
    ).toEqual(beforeSpecies.updatedAt);
    expect(
      (await prisma.background.findUniqueOrThrow({ where: { id: backgroundId } })).updatedAt,
    ).toEqual(beforeBackground.updatedAt);
  });

  it("rolls back a critical Species failure and leaves the candidate unresolved", async () => {
    const invalid = {
      ...emberkin,
      name: `Invalid Speed Species ${suffix}`,
      walkSpeed: -1,
      variants: [],
    } satisfies CandidateSpeciesData;
    const candidate = await prisma.speciesImportCandidate.create({
      data: {
        importJobId: speciesJobId,
        candidateKind: "SPECIES",
        sourcePageStart: 70,
        sourcePageEnd: 70,
        extractionMethod: "NATIVE",
        rawText: "invalid transaction fixture",
        parsedData: invalid as Prisma.InputJsonValue,
        confidence: 0.9,
        confidenceLevel: "HIGH",
        status: "PARSED",
      },
    });
    await expect(importSpeciesCandidate(prisma, candidate.id, invalid)).rejects.toThrow();
    expect(await prisma.species.count({ where: { name: invalid.name } })).toBe(0);
    expect(
      (await prisma.speciesImportCandidate.findUniqueOrThrow({ where: { id: candidate.id } }))
        .status,
    ).toBe("PARSED");
  });
});
