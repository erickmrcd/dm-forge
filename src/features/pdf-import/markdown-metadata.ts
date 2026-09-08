import { z } from "zod";

export const documentMarkdownMetadataSchema = z.object({
  markdownFile: z.literal("extracted.md"),
  extractionVersion: z.string().min(1),
  extractionStatus: z.enum(["EXTRACTED", "PARTIAL", "FAILED"]),
  pageCount: z.number().int().nonnegative(),
  textPages: z.number().int().nonnegative(),
  ocrPages: z.number().int().nonnegative(),
  failedPages: z.number().int().nonnegative(),
  pageErrors: z.array(z.object({ pageNumber: z.number().int().positive(), message: z.string() })),
  createdAt: z.string().optional(),
  sourceDocumentId: z.string().optional(),
});

export type DocumentMarkdownMetadata = z.infer<typeof documentMarkdownMetadataSchema>;

export function isReusableDocumentMarkdown(path: string | null | undefined, metadata: unknown) {
  if (!path) return false;
  const parsed = documentMarkdownMetadataSchema.safeParse(metadata);
  return parsed.success && parsed.data.extractionStatus !== "FAILED";
}
