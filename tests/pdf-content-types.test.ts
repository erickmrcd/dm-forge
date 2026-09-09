import { describe, expect, it } from "vitest";
import {
  PDF_CONTENT_TYPES,
  importJobType,
  pdfContentTypeForJob,
  pdfImportJobPlan,
  uniquePdfContentTypes,
} from "../src/features/pdf-import/content-types";

describe("PDF content type batches", () => {
  it("keeps valid selections in order and removes duplicates", () => {
    expect(uniquePdfContentTypes(["SPELLS", "MONSTERS", "SPELLS", "UNKNOWN"])).toEqual([
      "SPELLS",
      "MONSTERS",
    ]);
  });

  it("extracts once and reuses the document for subsequent content types", () => {
    expect(pdfImportJobPlan(["CHARACTER_CLASSES", "SPELLS", "FEATS"], false)).toEqual([
      {
        contentType: "CHARACTER_CLASSES",
        type: "CHARACTER_CLASS_PDF",
        reuseExtraction: false,
      },
      { contentType: "SPELLS", type: "SPELL_PDF", reuseExtraction: true },
      { contentType: "FEATS", type: "FEAT_PDF", reuseExtraction: true },
    ]);
  });

  it("reuses an existing Markdown document for every selected type", () => {
    expect(pdfImportJobPlan(["SPECIES", "BACKGROUNDS"], true)).toEqual([
      { contentType: "SPECIES", type: "SPECIES_PDF", reuseExtraction: true },
      { contentType: "BACKGROUNDS", type: "BACKGROUND_PDF", reuseExtraction: true },
    ]);
  });

  it("maps every content type to and from its job type", () => {
    for (const contentType of PDF_CONTENT_TYPES) {
      expect(pdfContentTypeForJob(importJobType(contentType))).toBe(contentType);
    }
  });
});
