import { z } from "zod";

export const abilityNames = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

export const statBlockEntrySchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
});

export type StatBlockEntry = z.infer<typeof statBlockEntrySchema>;

export const statBlockEntriesSchema = z.array(statBlockEntrySchema);

export function parseStatBlockEntries(value: unknown): StatBlockEntry[] {
  const result = statBlockEntriesSchema.safeParse(value);
  return result.success ? result.data : [];
}

export function getAbilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function formatAbilityModifier(score: number): string {
  const modifier = getAbilityModifier(score);
  return modifier >= 0 ? `+${modifier}` : String(modifier);
}

export function parseChallengeRating(label: string): number {
  const fractions: Record<string, number> = {
    "1/8": 0.125,
    "1/4": 0.25,
    "1/2": 0.5,
  };
  const value = fractions[label] ?? Number(label);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid challenge rating: ${label}`);
  }
  return value;
}

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function monsterHref(monster: {
  id: string;
  slug: string;
  sourceType: "SRD_5_1" | "PRIVATE_PDF" | "HOMEBREW";
}): string {
  return monster.sourceType === "HOMEBREW"
    ? `/monsters/${monster.id}`
    : `/compendium/monsters/${monster.slug}`;
}
