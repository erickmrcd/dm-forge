export function levelRange(min: number | null, max: number | null): string {
  if (min === null && max === null) return "Any level";
  if (min === max || max === null) return `Level ${min ?? max}`;
  if (min === null) return `Up to level ${max}`;
  return `Levels ${min}–${max}`;
}

export function labelForStatus(status: string): string {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

export function numberOrNull(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseNamedEntries(value: string): Array<{ name: string; description: string }> {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const separator = line.indexOf(":");
      if (separator < 0) return { name: line, description: "" };
      return {
        name: line.slice(0, separator).trim(),
        description: line.slice(separator + 1).trim(),
      };
    });
}

export function entriesToText(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .filter(
      (entry): entry is { name: string; description: string } =>
        typeof entry === "object" &&
        entry !== null &&
        "name" in entry &&
        "description" in entry &&
        typeof entry.name === "string" &&
        typeof entry.description === "string",
    )
    .map((entry) => `${entry.name}: ${entry.description}`)
    .join("\n");
}
