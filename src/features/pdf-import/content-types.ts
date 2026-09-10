import type { ImportJobType } from "../../generated/prisma/client";

export const PDF_CONTENT_TYPES = [
  "MONSTERS",
  "SPELLS",
  "MAGIC_ITEMS",
  "CHARACTER_CLASSES",
  "FEATS",
  "SPECIES",
  "BACKGROUNDS",
] as const;

export type PdfContentType = (typeof PDF_CONTENT_TYPES)[number];

export const PDF_CONTENT_TYPE_LABELS: Record<PdfContentType, string> = {
  MONSTERS: "Monsters",
  SPELLS: "Spells",
  MAGIC_ITEMS: "Magic Items",
  CHARACTER_CLASSES: "Classes / Subclasses",
  FEATS: "Feats",
  SPECIES: "Species",
  BACKGROUNDS: "Backgrounds",
};

const PDF_CONTENT_TYPE_SET = new Set<string>(PDF_CONTENT_TYPES);

export function isPdfContentType(value: unknown): value is PdfContentType {
  return typeof value === "string" && PDF_CONTENT_TYPE_SET.has(value);
}

export function uniquePdfContentTypes(values: readonly unknown[]): PdfContentType[] {
  return [...new Set(values.filter(isPdfContentType))];
}

export function importJobType(value: PdfContentType): ImportJobType {
  return value === "SPELLS"
    ? "SPELL_PDF"
    : value === "MAGIC_ITEMS"
      ? "MAGIC_ITEM_PDF"
      : value === "CHARACTER_CLASSES"
        ? "CHARACTER_CLASS_PDF"
        : value === "FEATS"
          ? "FEAT_PDF"
          : value === "SPECIES"
            ? "SPECIES_PDF"
            : value === "BACKGROUNDS"
              ? "BACKGROUND_PDF"
              : "MONSTER_PDF";
}

export function pdfContentTypeForJob(type: ImportJobType): PdfContentType {
  return type === "SPELL_PDF"
    ? "SPELLS"
    : type === "MAGIC_ITEM_PDF"
      ? "MAGIC_ITEMS"
      : type === "CHARACTER_CLASS_PDF"
        ? "CHARACTER_CLASSES"
        : type === "FEAT_PDF"
          ? "FEATS"
          : type === "SPECIES_PDF"
            ? "SPECIES"
            : type === "BACKGROUND_PDF"
              ? "BACKGROUNDS"
              : "MONSTERS";
}

export function pdfImportJobPlan(
  contentTypes: readonly PdfContentType[],
  reuseFirstExtraction: boolean,
) {
  return uniquePdfContentTypes(contentTypes).map((contentType, index) => ({
    contentType,
    type: importJobType(contentType),
    reuseExtraction: reuseFirstExtraction || index > 0,
  }));
}
