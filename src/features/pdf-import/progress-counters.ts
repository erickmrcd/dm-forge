const nonnegativeInteger = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;

export function normalizedImportProgress(value: Record<string, unknown>) {
  const totalPages = nonnegativeInteger(value.totalPages);
  const rawProcessed = nonnegativeInteger(value.processedPages);
  const processedPages =
    rawProcessed === undefined
      ? undefined
      : totalPages === undefined
        ? rawProcessed
        : Math.min(rawProcessed, totalPages);
  const rawCurrent = nonnegativeInteger(value.currentPage) ?? processedPages;
  const currentPage =
    rawCurrent === undefined
      ? undefined
      : totalPages === undefined
        ? rawCurrent
        : Math.min(rawCurrent, totalPages);
  const nativePages =
    processedPages === undefined
      ? nonnegativeInteger(value.nativePages)
      : Math.min(nonnegativeInteger(value.nativePages) ?? 0, processedPages);
  const ocrPages =
    processedPages === undefined
      ? nonnegativeInteger(value.ocrPages)
      : Math.min(nonnegativeInteger(value.ocrPages) ?? 0, processedPages - (nativePages ?? 0));

  return {
    totalPages,
    processedPages,
    currentPage,
    nativePages,
    ocrPages,
    failedPages:
      processedPages === undefined
        ? nonnegativeInteger(value.failedPages)
        : Math.min(nonnegativeInteger(value.failedPages) ?? 0, processedPages),
    detectedCandidates: nonnegativeInteger(value.detectedCandidates),
    detectedClasses: nonnegativeInteger(value.detectedClasses),
    detectedSubclasses: nonnegativeInteger(value.detectedSubclasses),
    detectedSpecies: nonnegativeInteger(value.detectedSpecies),
    detectedVariants: nonnegativeInteger(value.detectedVariants),
    detectedBackgrounds: nonnegativeInteger(value.detectedBackgrounds),
    detectedFeatures: nonnegativeInteger(value.detectedFeatures),
    characteristicTables: nonnegativeInteger(value.characteristicTables),
    progressionRows: nonnegativeInteger(value.progressionRows),
    warningCount: nonnegativeInteger(value.warningCount),
  };
}
