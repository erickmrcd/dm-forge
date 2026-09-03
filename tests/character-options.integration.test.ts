import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { globalSearch } from "../src/features/search/global-search";
import {
  importClassCandidate,
  importFeatCandidate,
} from "../src/features/pdf-import/character-option-importer";
import { saveCandidateReview } from "../src/features/pdf-import/review-state";
import type { CandidateClassData, CandidateFeatData } from "../src/features/pdf-import/schemas";
import type { Prisma } from "../src/generated/prisma/client";

const suffix = crypto.randomUUID().slice(0, 8);
let bookId = "";
let supplementBookId = "";
let documentId = "";
let supplementDocumentId = "";
let classJobId = "";
let supplementJobId = "";
let featJobId = "";
const classIds: string[] = [];
const featIds: string[] = [];

const warden: CandidateClassData = {
  candidateKind: "CLASS",
  name: `Warden ${suffix}`,
  description: "A wholly fictional guardian class for deterministic tests.",
  hitDie: 10,
  hitDieSourceText: "Hit Dice: d10 per warden level",
  primaryAbilities: ["Wisdom"],
  savingThrowProficiencies: ["Strength", "Wisdom"],
  armorProficiencies: ["Light armor", "Medium armor", "Shields"],
  weaponProficiencies: ["Simple weapons"],
  toolProficiencies: ["Herbalism kit"],
  skillChoices: { choose: 2, from: ["Nature", "Survival"] },
  startingEquipment: ["Shield", "Traveler's pack"],
  startingGold: null,
  progression: [
    {
      level: 1,
      proficiencyBonus: 2,
      featureNames: ["Guardian's Mark"],
      progressionData: { wards: 2 },
      sourcePage: 10,
      tableConfidence: 0.96,
    },
    {
      level: 2,
      proficiencyBonus: 2,
      featureNames: ["Earthen Step"],
      progressionData: { wards: 2 },
      sourcePage: 10,
      tableConfidence: 0.95,
    },
    {
      level: 3,
      proficiencyBonus: 2,
      featureNames: ["Warden Path"],
      progressionData: { wards: 3 },
      sourcePage: 10,
      tableConfidence: 0.95,
    },
  ],
  features: [
    {
      name: "Guardian's Mark",
      level: 1,
      description: "A protective mark warns nearby allies.",
      order: 0,
      pageStart: 11,
      pageEnd: 12,
    },
    {
      name: "Earthen Step",
      level: 2,
      description: "Loose stone does not slow your careful travel.",
      order: 1,
      pageStart: 12,
      pageEnd: 12,
    },
  ],
  subclasses: [
    {
      name: `Path of the Stone Sentinel ${suffix}`,
      description: "A fictional path of patient stone.",
      parentClassName: `Warden ${suffix}`,
      pageStart: 16,
      pageEnd: 18,
      features: [
        {
          name: "Sentinel Stance",
          level: 3,
          description: "You adopt a protective stance.",
          order: 0,
          pageStart: 16,
          pageEnd: 17,
        },
        {
          name: "Granite Reprisal",
          level: 7,
          description: "Stone answers a nearby threat.",
          order: 1,
          pageStart: 18,
          pageEnd: 18,
        },
      ],
    },
  ],
};

const feat: CandidateFeatData = {
  name: `Iron Memory ${suffix}`,
  prerequisiteText: "Level 4+",
  repeatable: null,
  description: "You remember a deliberately observed route with remarkable precision.",
};

describe.sequential("character option persistence", () => {
  beforeAll(async () => {
    await prisma.$connect();
    const book = await prisma.sourceBook.create({
      data: {
        slug: `warden-book-${suffix}`,
        title: `Warden Book ${suffix}`,
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
        sourceType: "PRIVATE",
      },
    });
    bookId = book.id;
    const supplement = await prisma.sourceBook.create({
      data: {
        slug: `warden-supplement-${suffix}`,
        title: `Warden Supplement ${suffix}`,
        ruleset: "DND_5E_2014",
        language: "ENGLISH",
        sourceType: "PRIVATE",
      },
    });
    supplementBookId = supplement.id;
    const document = await prisma.sourceDocument.create({
      data: {
        sourceBookId: book.id,
        title: book.title,
        originalFilename: "warden.pdf",
        storedFilename: `${suffix}.pdf`,
        storagePath: `documents/${suffix}.pdf`,
        sha256: `warden-${suffix}`,
        mimeType: "application/pdf",
      },
    });
    documentId = document.id;
    const supplementDocument = await prisma.sourceDocument.create({
      data: {
        sourceBookId: supplement.id,
        title: supplement.title,
        originalFilename: "warden-supplement.pdf",
        storedFilename: `${suffix}-supplement.pdf`,
        storagePath: `documents/${suffix}-supplement.pdf`,
        sha256: `warden-supplement-${suffix}`,
        mimeType: "application/pdf",
      },
    });
    supplementDocumentId = supplementDocument.id;
    classJobId = (
      await prisma.importJob.create({
        data: {
          sourceDocumentId: document.id,
          type: "CHARACTER_CLASS_PDF",
          status: "REVIEW_REQUIRED",
        },
      })
    ).id;
    featJobId = (
      await prisma.importJob.create({
        data: { sourceDocumentId: document.id, type: "FEAT_PDF", status: "REVIEW_REQUIRED" },
      })
    ).id;
    supplementJobId = (
      await prisma.importJob.create({
        data: {
          sourceDocumentId: supplementDocument.id,
          type: "CHARACTER_CLASS_PDF",
          status: "REVIEW_REQUIRED",
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.subclassFeature.deleteMany({ where: { subclass: { classId: { in: classIds } } } });
    await prisma.subclass.deleteMany({ where: { classId: { in: classIds } } });
    await prisma.classFeature.deleteMany({ where: { classId: { in: classIds } } });
    await prisma.classProgressionLevel.deleteMany({ where: { classId: { in: classIds } } });
    await prisma.characterClass.deleteMany({ where: { id: { in: classIds } } });
    await prisma.feat.deleteMany({ where: { id: { in: featIds } } });
    await prisma.sourceDocument.deleteMany({
      where: { id: { in: [documentId, supplementDocumentId] } },
    });
    await prisma.sourceBook.deleteMany({ where: { id: { in: [bookId, supplementBookId] } } });
    await prisma.$disconnect();
  });

  it("atomically imports class progression, features, subclass hierarchy, and granular provenance", async () => {
    const candidate = await prisma.classImportCandidate.create({
      data: {
        importJobId: classJobId,
        candidateKind: "CLASS",
        sourcePageStart: 10,
        sourcePageEnd: 18,
        extractionMethod: "HYBRID",
        rawText: "fictional warden source",
        parsedData: warden as Prisma.InputJsonValue,
        confidence: 0.94,
        confidenceLevel: "HIGH",
        status: "PARSED",
        parserVersion: "fixture/0.2.3",
      },
    });
    const result = await importClassCandidate(prisma, candidate.id, warden);
    classIds.push(result.entityId!);
    const saved = await prisma.characterClass.findUniqueOrThrow({
      where: { id: result.entityId! },
      include: {
        progressionLevels: true,
        features: true,
        subclasses: { include: { features: true, sources: true } },
        sources: true,
      },
    });
    expect(saved.hitDie).toBe(10);
    expect(saved.progressionLevels).toHaveLength(3);
    expect(saved.progressionLevels[0]?.progressionData).toEqual({ wards: 2 });
    expect(saved.features[0]).toMatchObject({
      level: 1,
      pageStart: 11,
      pageEnd: 12,
      sourceDocumentId: documentId,
    });
    expect(saved.subclasses[0]?.features).toHaveLength(2);
    expect(saved.sources[0]).toMatchObject({
      pageStart: 10,
      pageEnd: 18,
      importMethod: "PRIVATE_PDF_HYBRID",
    });
  });

  it("rolls back a partially written hierarchy when a critical child write fails", async () => {
    const invalid = {
      ...warden,
      name: `Broken Warden ${suffix}`,
      subclasses: [warden.subclasses[0]!, { ...warden.subclasses[0]! }],
    };
    const candidate = await prisma.classImportCandidate.create({
      data: {
        importJobId: classJobId,
        candidateKind: "CLASS",
        sourcePageStart: 20,
        sourcePageEnd: 21,
        extractionMethod: "NATIVE",
        rawText: "invalid fictional class",
        parsedData: invalid as Prisma.InputJsonValue,
        confidence: 0.6,
        confidenceLevel: "LOW",
        status: "NEEDS_REVIEW",
      },
    });
    await expect(importClassCandidate(prisma, candidate.id, invalid)).rejects.toThrow();
    expect(await prisma.characterClass.count({ where: { name: invalid.name } })).toBe(0);
  });

  it("imports a standalone subclass from a different source without modifying its parent", async () => {
    const parentId = classIds[0]!;
    const parentBefore = await prisma.characterClass.findUniqueOrThrow({ where: { id: parentId } });
    const data: CandidateClassData = {
      candidateKind: "SUBCLASS",
      parentClassName: parentBefore.name,
      subclass: {
        name: `Path of the River Watch ${suffix}`,
        description: "A supplemental fictional subclass.",
        parentClassName: parentBefore.name,
        pageStart: 34,
        pageEnd: 38,
        features: [
          {
            name: "River Vigil",
            level: 3,
            description: "You read subtle changes in a river's current.",
            order: 0,
            pageStart: 34,
            pageEnd: 35,
          },
        ],
      },
    };
    const candidate = await prisma.classImportCandidate.create({
      data: {
        importJobId: supplementJobId,
        candidateKind: "SUBCLASS",
        sourcePageStart: 34,
        sourcePageEnd: 38,
        extractionMethod: "NATIVE",
        rawText: "fictional supplement",
        parsedData: data,
        confidence: 0.92,
        confidenceLevel: "HIGH",
        status: "PARSED",
        matchedParentClassId: parentId,
      },
    });
    const result = await importClassCandidate(
      prisma,
      candidate.id,
      data,
      "KEEP_SEPARATE",
      parentId,
    );
    const saved = await prisma.subclass.findUniqueOrThrow({
      where: { id: result.entityId! },
      include: { sources: true, features: true },
    });
    expect(saved.classId).toBe(parentId);
    expect(saved.sources[0]).toMatchObject({
      sourceBookId: supplementBookId,
      pageStart: 34,
      pageEnd: 38,
    });
    expect(
      (await prisma.characterClass.findUniqueOrThrow({ where: { id: parentId } })).updatedAt,
    ).toEqual(parentBefore.updatedAt);
  });

  it("imports a feat and exposes all three character option types in global search", async () => {
    const candidate = await prisma.featImportCandidate.create({
      data: {
        importJobId: featJobId,
        sourcePageStart: 40,
        sourcePageEnd: 41,
        extractionMethod: "OCR",
        rawText: feat.description,
        parsedData: feat,
        confidence: 0.95,
        confidenceLevel: "HIGH",
        status: "PARSED",
      },
    });
    const result = await importFeatCandidate(prisma, candidate.id, feat);
    featIds.push(result.entityId!);
    const results = await globalSearch(suffix, prisma);
    expect(results.map((item) => item.type)).toEqual(
      expect.arrayContaining(["Class", "Subclass", "Feat"]),
    );
    expect(
      await prisma.featSource.count({
        where: { featId: result.entityId!, pageStart: 40, pageEnd: 41 },
      }),
    ).toBe(1);
  });

  it("persists reviewed data separately and restores it when review resumes", async () => {
    const parsed: CandidateFeatData = {
      name: "",
      prerequisiteText: null,
      repeatable: null,
      description: "",
    };
    const candidate = await prisma.featImportCandidate.create({
      data: {
        importJobId: featJobId,
        sourcePageStart: 44,
        sourcePageEnd: 44,
        extractionMethod: "NATIVE",
        rawText: "fictional incomplete feat",
        parsedData: parsed,
        confidence: 0.96,
        confidenceLevel: "HIGH",
        status: "NEEDS_REVIEW",
      },
    });
    const formData = new FormData();
    formData.set("name", `Patient Cartographer ${suffix}`);
    formData.set("description", "You can retrace routes you deliberately studied.");
    formData.set("repeatable", "false");

    const saved = await saveCandidateReview(prisma, candidate.id, "FEATS", formData);
    expect(saved.validation.valid).toBe(true);

    const resumed = await prisma.featImportCandidate.findUniqueOrThrow({
      where: { id: candidate.id },
    });
    expect(resumed.parsedData).toEqual(parsed);
    expect(resumed.reviewedData).toMatchObject({ name: `Patient Cartographer ${suffix}` });
    expect(resumed.validationIssues).toEqual([]);
    expect(resumed.validatedAt).toBeInstanceOf(Date);
    expect(resumed.status).toBe("PARSED");
  });
});
