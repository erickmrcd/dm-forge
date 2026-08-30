export function importPipelineFailureCode(error: unknown): string {
  if (error instanceof SyntaxError) return "WORKER_RESULT_INVALID_JSON";
  if (error instanceof Error && error.name === "ZodError") return "WORKER_RESULT_SCHEMA_INVALID";
  return "IMPORT_PIPELINE_INTERNAL_ERROR";
}
