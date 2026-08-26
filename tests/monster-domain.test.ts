import { describe, expect, it } from "vitest";
import {
  formatAbilityModifier,
  getAbilityModifier,
  parseChallengeRating,
} from "../src/domain/monster";

describe("monster domain helpers", () => {
  it("calculates and formats ability modifiers", () => {
    expect(getAbilityModifier(1)).toBe(-5);
    expect(getAbilityModifier(8)).toBe(-1);
    expect(getAbilityModifier(10)).toBe(0);
    expect(getAbilityModifier(18)).toBe(4);
    expect(formatAbilityModifier(18)).toBe("+4");
    expect(formatAbilityModifier(8)).toBe("-1");
  });

  it("sorts challenge ratings by numeric value instead of label", () => {
    const labels = ["1", "1/2", "2", "1/4", "1/8", "0"];
    labels.sort((left, right) => parseChallengeRating(left) - parseChallengeRating(right));
    expect(labels).toEqual(["0", "1/8", "1/4", "1/2", "1", "2"]);
  });

  it("rejects an invalid challenge rating", () => {
    expect(() => parseChallengeRating("ancient")).toThrow("Invalid challenge rating");
  });
});
