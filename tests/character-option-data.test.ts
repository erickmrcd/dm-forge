import { describe, expect, it } from "vitest";
import { candidateClassFromFormData } from "../src/features/pdf-import/character-option-data";
import type { CandidateClassData } from "../src/features/pdf-import/schemas";

const fallback: CandidateClassData = {
  candidateKind: "CLASS",
  name: "Warden",
  description: null,
  hitDie: 10,
  hitDieSourceText: "d10",
  primaryAbilities: ["Wisdom"],
  savingThrowProficiencies: ["Strength", "Wisdom"],
  armorProficiencies: ["Light armor"],
  weaponProficiencies: ["Simple weapons"],
  toolProficiencies: [],
  skillChoices: {},
  startingEquipment: [],
  startingGold: null,
  progression: [],
  features: [],
  subclasses: [
    {
      name: "Path of Embers",
      description: "The first description.",
      parentClassName: "Warden",
      pageStart: 12,
      pageEnd: 13,
      features: [
        {
          name: "Ember Guard",
          level: 3,
          description: "The original feature text.",
          order: 0,
          pageStart: 12,
          pageEnd: 12,
        },
      ],
    },
  ],
};

describe("candidateClassFromFormData", () => {
  it("persists structured subclass and subclass-feature edits", () => {
    const formData = new FormData();
    formData.set("subclassesJson", JSON.stringify(fallback.subclasses));
    formData.set("subclass.0.name", "Path of Cinders");
    formData.set("subclass.0.description", "An edited subclass description.");
    formData.set("subclass.0.feature.0.name", "Cinder Guard");
    formData.set("subclass.0.feature.0.level", "6");
    formData.set("subclass.0.feature.0.description", "An edited feature description.");
    formData.set("subclass.0.feature.0.excluded", "on");

    const result = candidateClassFromFormData(formData, fallback);

    expect(result.candidateKind).toBe("CLASS");
    if (result.candidateKind !== "CLASS") throw new Error("Expected a class candidate");
    expect(result.subclasses[0]).toMatchObject({
      name: "Path of Cinders",
      description: "An edited subclass description.",
      excluded: false,
    });
    expect(result.subclasses[0]!.features[0]).toMatchObject({
      name: "Cinder Guard",
      level: 6,
      description: "An edited feature description.",
      excluded: true,
    });
  });
});
