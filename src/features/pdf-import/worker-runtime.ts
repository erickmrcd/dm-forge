import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { isPackagedRuntime, resolveAppPaths } from "../../lib/app-paths";

export type PdfWorkerInvocation = {
  command: string;
  prefixArguments: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
};

export async function resolvePdfWorkerInvocation(): Promise<PdfWorkerInvocation> {
  const paths = resolveAppPaths();
  if (isPackagedRuntime()) {
    await access(paths.pdfWorkerExecutable, constants.X_OK);
    await access(paths.tesseractExecutable, constants.X_OK);
    return {
      command: paths.pdfWorkerExecutable,
      prefixArguments: [],
      cwd: paths.appRoot,
      env: {
        ...process.env,
        DMFORGE_TESSERACT_EXE: paths.tesseractExecutable,
        TESSDATA_PREFIX: paths.tessdata,
      },
    };
  }

  return {
    command: process.env.PDF_WORKER_PYTHON?.trim() || "python",
    prefixArguments: [paths.pdfWorkerScript],
    cwd: paths.appRoot,
    env: process.env,
  };
}
