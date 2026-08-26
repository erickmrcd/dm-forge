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

export function abilityModifier(score: number): string {
  const modifier = Math.floor((score - 10) / 2);
  return modifier >= 0 ? `+${modifier}` : String(modifier);
}
