import { describe, expect, it } from "vitest";
import type { CandidateClassData, CandidateMonsterData } from "../src/features/pdf-import/schemas";
import {
  assertCanApprove,
  canApprove,
  candidateStatusForValidation,
  isBulkImportable,
  mergeValidationIssues,
  resolveClassFeatureLevels,
  validateClassCandidate,
  validateFeatCandidateData,
  validateMonsterCandidate,
} from "../src/features/pdf-import/validation";
import {
  matchesReviewFilter,
  reviewPriority,
} from "../src/app/compendium/import/review-queue-filters";

const sourceContext = {
  ruleset: "DND_5E_2014" as const,
  privateImport: true,
  sourceBookId: "fictional-book",
  sourceDocumentId: "fictional-document",
  sourcePageStart: 1,
  sourcePageEnd: 10,
  sourcePageCount: 10,
};

const warden: CandidateClassData = {
  candidateKind: "CLASS",
  name: "Warden",
  description: "A fictional guardian class.",
  hitDie: 10,
  hitDieSourceText: "Hit Die: d10",
  primaryAbilities: ["Wisdom"],
  savingThrowProficiencies: ["Strength", "Wisdom"],
  armorProficiencies: ["Light armor"],
  weaponProficiencies: ["Simple weapons"],
  toolProficiencies: [],
  skillChoices: { choose: 2 },
  startingEquipment: [],
  startingGold: null,
  progression: Array.from({ length: 20 }, (_, index) => {
    const level = index + 1;
    return {
      level,
      proficiencyBonus: 2 + Math.floor(index / 4),
      featureNames: level === 1 ? ["Guardian Mark"] : level === 5 ? ["Earthen Step"] : [],
      progressionData: {},
      sourcePage: 3,
      tableConfidence: 0.98,
    };
  }),
  features: [
    {
      name: "Guardian Mark",
      level: 1,
      description: "A ward alerts nearby allies.",
      order: 0,
      pageStart: 4,
      pageEnd: 4,
    },
    {
      name: "Earthen Step",
      level: 5,
      description: "Rocky ground does not slow you.",
      order: 1,
      pageStart: 5,
      pageEnd: 5,
    },
  ],
  subclasses: [
    {
      name: "Stone Sentinel",
      description: "A patient protector.",
      parentClassName: "Warden",
      pageStart: 7,
      pageEnd: 8,
      features: [
        {
          name: "Granite Guard",
          level: 3,
          description: "Take a steady defensive stance.",
          order: 0,
          pageStart: 8,
          pageEnd: 8,
        },
      ],
    },
    {
      name: "River Watcher",
      description: "A vigilant traveler.",
      parentClassName: "Warden",
      pageStart: 9,
      pageEnd: 10,
      features: [
        {
          name: "Current Sense",
          level: 3,
          description: "Read subtle changes in nearby currents.",
          order: 0,
          pageStart: 10,
          pageEnd: 10,
        },
      ],
    },
  ],
};

const monster: CandidateMonsterData = {
  name: "Ember Burrower",
  size: "Medium",
  type: "elemental",
  subtype: null,
  alignment: "unaligned",
  armorClass: 14,
  armorClassDescription: null,
  hitPoints: 45,
  hitDice: "6d8 + 18",
  speed: "30 ft.",
  walkSpeed: 30,
  flySpeed: null,
  swimSpeed: null,
  climbSpeed: null,
  burrowSpeed: null,
  hover: false,
  strength: 16,
  dexterity: 12,
  constitution: 16,
  intelligence: 5,
  wisdom: 11,
  charisma: 7,
  savingThrows: {},
  skills: {},
  damageVulnerabilities: [],
  damageResistances: [],
  damageImmunities: [],
  conditionImmunities: [],
  senses: "",
  passivePerception: null,
  languages: "",
  challengeRating: "2",
  challengeRatingValue: 2,
  experiencePoints: 450,
  proficiencyBonus: 2,
  traits: [],
  actions: [{ name: "Claw", description: "A fictional melee attack." }],
  bonusActions: [],
  reactions: [],
  legendaryActions: [],
  lairActions: [],
  regionalEffects: [],
  spellcasting: [],
};

const issueCodes = (data: CandidateClassData) =>
  validateClassCandidate(data, sourceContext).issues.map((issue) => issue.code);

describe("candidate validation architecture", () => {
  it("deduplicates worker and application copies of the same field issue", () => {
    const validation = mergeValidationIssues(
      [
        {
          severity: "WARNING",
          code: "PROGRESSION_FEATURE_NOT_FOUND",
          field: "progression.level.2",
          message: "Progression feature has no detected class feature description.",
          page: 60,
        },
      ],
      [
        {
          severity: "WARNING",
          code: "PROGRESSION_FEATURE_NOT_FOUND",
          field: "progression.level.2",
          message: "Progression feature has no detected description.",
        },
      ],
    );

    expect(validation.issues).toHaveLength(1);
    expect(validation.issues[0]?.page).toBe(60);
  });

  it("accepts a complete fictional Warden aggregate with granular provenance", () => {
    const validation = validateClassCandidate(warden, sourceContext);
    expect(validation).toMatchObject({ valid: true, issues: [] });
  });

  it("detects a missing level in an otherwise complete progression", () => {
    const broken = { ...warden, progression: warden.progression.filter((row) => row.level !== 7) };
    const validation = validateClassCandidate(broken, sourceContext);
    expect(validation.issues).toContainEqual(
      expect.objectContaining({ code: "CLASS_PROGRESSION_INCOMPLETE", severity: "ERROR" }),
    );
    expect(candidateStatusForValidation(validation, "HIGH")).toBe("NEEDS_REVIEW");
  });

  it("reports progression features without descriptions as warnings", () => {
    const progression = warden.progression.map((row) =>
      row.level === 5 ? { ...row, featureNames: [...row.featureNames, "Stone Call"] } : row,
    );
    expect(issueCodes({ ...warden, progression })).toContain("PROGRESSION_FEATURE_NOT_FOUND");
    expect(
      validateClassCandidate({ ...warden, progression }, sourceContext).issues.find(
        (issue) => issue.code === "PROGRESSION_FEATURE_NOT_FOUND",
      )?.severity,
    ).toBe("WARNING");
  });

  it("accepts subclass placeholders in the class progression", () => {
    const progression = warden.progression.map((row) =>
      row.level === 6 ? { ...row, featureNames: ["Rasgo de Senda"] } : row,
    );
    expect(issueCodes({ ...warden, progression })).not.toContain("PROGRESSION_FEATURE_NOT_FOUND");
  });

  it("accepts progression improvements that reference an existing feature", () => {
    const progression = warden.progression.map((row) =>
      row.level === 6 ? { ...row, featureNames: ["Improvement to Earthen Step"] } : row,
    );
    expect(issueCodes({ ...warden, progression })).not.toContain("PROGRESSION_FEATURE_NOT_FOUND");
  });

  it("does not overwrite a strong feature-level conflict", () => {
    const features = warden.features.map((feature) =>
      feature.name === "Earthen Step" ? { ...feature, level: 7 } : feature,
    );
    const candidate = { ...warden, features };
    expect(resolveClassFeatureLevels(candidate)).toEqual(candidate);
    expect(issueCodes(candidate)).toContain("FEATURE_LEVEL_CONFLICT");
  });

  it("keeps an out-of-range parsed feature visible but blocks approval", () => {
    const features = warden.features.map((feature) =>
      feature.name === "Earthen Step" ? { ...feature, level: 27 } : feature,
    );
    const validation = validateClassCandidate({ ...warden, features }, sourceContext);
    expect(validation.issues).toContainEqual(
      expect.objectContaining({ code: "CLASS_FEATURE_LEVEL_INVALID", severity: "ERROR" }),
    );
    expect(canApprove(validation)).toBe(false);
  });

  it("resolves an unambiguous missing feature level from progression evidence", () => {
    const features = warden.features.map((feature) =>
      feature.name === "Earthen Step" ? { ...feature, level: null } : feature,
    );
    const resolved = resolveClassFeatureLevels({ ...warden, features });
    expect(resolved.candidateKind).toBe("CLASS");
    if (resolved.candidateKind === "CLASS") expect(resolved.features[1]?.level).toBe(5);
  });

  it("detects a subclass feature outside its physical boundary", () => {
    const first = warden.subclasses[0]!;
    const subclasses = [
      { ...first, features: [{ ...first.features[0]!, pageStart: 9, pageEnd: 9 }] },
      warden.subclasses[1]!,
    ];
    expect(issueCodes({ ...warden, subclasses })).toContain("SUBCLASS_FEATURE_OUTSIDE_BOUNDARY");
  });

  it("blocks approval until a manual monster correction is revalidated", () => {
    const invalid = validateMonsterCandidate({ ...monster, strength: null });
    expect(canApprove(invalid)).toBe(false);
    expect(() => assertCanApprove(invalid)).toThrow("Approval blocked");
    expect(invalid.issues).toContainEqual(
      expect.objectContaining({ code: "ABILITY_SCORE_MISSING", field: "strength" }),
    );

    const corrected = validateMonsterCandidate({ ...monster, strength: 23 });
    expect(canApprove(corrected)).toBe(true);
    expect(() => assertCanApprove(corrected)).not.toThrow();
    expect(corrected.issues.some((issue) => issue.field === "strength")).toBe(false);
  });

  it("bulk-selects only high-confidence, valid, non-duplicate candidates", () => {
    const valid = validateFeatCandidateData({
      name: "Patient Cartographer",
      prerequisiteText: null,
      repeatable: false,
      description: "You can retrace routes you deliberately studied.",
    });
    const invalid = validateFeatCandidateData({
      name: "Incomplete Feat",
      prerequisiteText: null,
      repeatable: null,
      description: "",
    });
    const candidates = [
      {
        confidenceLevel: "HIGH" as const,
        status: "PARSED",
        hasDuplicate: false,
        validation: valid,
      },
      {
        confidenceLevel: "HIGH" as const,
        status: "PARSED",
        hasDuplicate: false,
        validation: invalid,
      },
      { confidenceLevel: "LOW" as const, status: "PARSED", hasDuplicate: false, validation: valid },
      { confidenceLevel: "HIGH" as const, status: "PARSED", hasDuplicate: true, validation: valid },
    ];
    expect(candidates.map(isBulkImportable)).toEqual([true, false, false, false]);
  });

  it("validates private provenance and candidate source ranges", () => {
    const validation = validateClassCandidate(warden, {
      ...sourceContext,
      sourceDocumentId: null,
      sourcePageStart: 10,
      sourcePageEnd: 4,
    });
    expect(validation.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["SOURCE_MISSING", "SOURCE_PAGE_INVALID"]),
    );
  });

  it("filters and prioritizes the Review queue by persisted validation severity", () => {
    const error = {
      confidenceLevel: "HIGH" as const,
      validationIssues: [
        { code: "ENTITY_NAME_MISSING", severity: "ERROR", message: "Name is required." },
      ],
      validationErrors: [],
      warnings: [],
    };
    const warning = {
      confidenceLevel: "LOW" as const,
      validationIssues: [
        { code: "OPTIONAL_FIELD_MISSING", severity: "WARNING", message: "Review this field." },
      ],
      validationErrors: [],
      warnings: [],
    };
    expect(matchesReviewFilter(error, "errors")).toBe(true);
    expect(matchesReviewFilter(warning, "warnings")).toBe(true);
    expect(matchesReviewFilter(error, "high")).toBe(true);
    expect(matchesReviewFilter(warning, "low")).toBe(true);
    expect(
      [warning, error].sort((left, right) => reviewPriority(left) - reviewPriority(right)),
    ).toEqual([error, warning]);
  });
});
