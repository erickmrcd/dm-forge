import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizedMonsterName, validateCandidate } from "../src/features/pdf-import/monster-data";
import { resolvePathInsideRoot } from "../src/features/pdf-import/private-path";
import {
  pdfImportMaxConcurrency,
  pdfImportPersistenceTimeoutMs,
} from "../src/features/pdf-import/job-policy";
import { normalizedImportProgress } from "../src/features/pdf-import/progress-counters";
import { importPipelineFailureCode } from "../src/features/pdf-import/import-errors";
import {
  persistedCandidateStatus,
  relevantHierarchyDuplicateId,
  uniqueDuplicateId,
} from "../src/features/pdf-import/candidate-status";
import {
  sourceFragmentSchema,
  type CandidateMonsterData,
} from "../src/features/pdf-import/schemas";

const candidate: CandidateMonsterData = {
  name: "Ash Cavern Stalker",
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

describe("PDF import domain helpers", () => {
  it("preserves Markdown semantics on source fragments", () => {
    expect(
      sourceFragmentSchema.parse({
        pageNumber: 7,
        text: "Ash Step. You cross ash safely.",
        x: 40,
        y: 72,
        width: 300,
        height: 12,
        readingOrder: 2,
        regionRole: "MAIN",
        relevance: "NORMAL",
        headingLevel: 4,
        entryHeading: false,
        cells: [],
        markdownStart: 120,
        markdownEnd: 165,
      }),
    ).toEqual(
      expect.objectContaining({
        headingLevel: 4,
        entryHeading: false,
        markdownStart: 120,
        markdownEnd: 165,
      }),
    );
  });

  it("normalizes names consistently for duplicate detection", () => {
    expect(normalizedMonsterName("  Ásh—Cavern STALKER ")).toBe("ash cavern stalker");
  });

  it("keeps valid fictional candidate data importable", () => {
    expect(validateCandidate(candidate).filter((issue) => issue.severity === "ERROR")).toEqual([]);
  });

  it("flags suspicious OCR dice without silently changing it", () => {
    const issues = validateCandidate({ ...candidate, hitDice: "2dB + 4" });
    expect(issues).toContainEqual(
      expect.objectContaining({ field: "hitDice", code: "SUSPECT_OCR_DICE" }),
    );
  });

  it("prevents path traversal outside private storage", () => {
    const root = path.resolve("storage/private");
    expect(() => resolvePathInsideRoot(root, "../../secrets.pdf")).toThrow(
      "outside private storage",
    );
    expect(() => resolvePathInsideRoot(root, path.resolve("secrets.pdf"))).toThrow(
      "relative paths",
    );
    expect(resolvePathInsideRoot(root, "documents/example.pdf")).toBe(
      path.join(root, "documents", "example.pdf"),
    );
  });

  it("limits heavy PDF work to one concurrent job by default", () => {
    const previous = process.env.PDF_IMPORT_MAX_CONCURRENCY;
    delete process.env.PDF_IMPORT_MAX_CONCURRENCY;
    expect(pdfImportMaxConcurrency()).toBe(1);
    process.env.PDF_IMPORT_MAX_CONCURRENCY = "2";
    expect(pdfImportMaxConcurrency()).toBe(2);
    if (previous === undefined) delete process.env.PDF_IMPORT_MAX_CONCURRENCY;
    else process.env.PDF_IMPORT_MAX_CONCURRENCY = previous;
  });

  it("allows large candidate batches enough time to persist", () => {
    const previous = process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS;
    delete process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS;
    expect(pdfImportPersistenceTimeoutMs()).toBe(120_000);
    process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS = "240";
    expect(pdfImportPersistenceTimeoutMs()).toBe(240_000);
    process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS = "invalid";
    expect(pdfImportPersistenceTimeoutMs()).toBe(120_000);
    if (previous === undefined) delete process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS;
    else process.env.PDF_IMPORT_PERSIST_TIMEOUT_SECONDS = previous;
  });

  it("does not treat a root-name collision as a child duplicate", () => {
    expect(relevantHierarchyDuplicateId("SUBCLASS", "same-name-class", undefined)).toBeUndefined();
    expect(relevantHierarchyDuplicateId("VARIANT", "same-name-species", undefined)).toBeUndefined();
    expect(relevantHierarchyDuplicateId("CLASS", "existing-class", undefined)).toBe(
      "existing-class",
    );
    expect(persistedCandidateStatus("PARSED", false)).toBe("PARSED");
    expect(persistedCandidateStatus("PARSED", true)).toBe("NEEDS_REVIEW");
    expect(uniqueDuplicateId(["one"])).toBe("one");
    expect(uniqueDuplicateId(["one", "two"])).toBeUndefined();
  });

  it("uses structured codes for invalid worker results", () => {
    expect(importPipelineFailureCode(new SyntaxError("bad json"))).toBe(
      "WORKER_RESULT_INVALID_JSON",
    );
    const schemaError = new Error("bad schema");
    schemaError.name = "ZodError";
    expect(importPipelineFailureCode(schemaError)).toBe("WORKER_RESULT_SCHEMA_INVALID");
  });

  it("clamps inconsistent progress counters before persistence", () => {
    expect(
      normalizedImportProgress({
        totalPages: 10,
        processedPages: 14,
        currentPage: 12,
        nativePages: 8,
        ocrPages: 8,
        failedPages: -1,
        detectedCandidates: -2,
      }),
    ).toMatchObject({
      totalPages: 10,
      processedPages: 10,
      currentPage: 10,
      nativePages: 8,
      ocrPages: 2,
      failedPages: 0,
      detectedCandidates: undefined,
    });
  });
});
