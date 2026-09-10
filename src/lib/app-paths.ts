import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type RuntimeMode = "development" | "packaged";

export type AppPaths = {
  mode: RuntimeMode;
  appRoot: string;
  appData: string;
  database: string;
  privateStorage: string;
  documents: string;
  documentUploads: string;
  imports: string;
  pages: string;
  logs: string;
  backups: string;
  userRuntime: string;
  config: string;
  configFile: string;
  runtime: string;
  pdfWorkerExecutable: string;
  pdfWorkerScript: string;
  tesseractExecutable: string;
  tessdata: string;
  srdData: string;
};

function configuredPath(name: string, fallback: string, base?: string): string {
  const configured = process.env[name]?.trim();
  if (!configured) return path.resolve(fallback);
  return path.isAbsolute(configured)
    ? path.normalize(configured)
    : path.resolve(base ?? process.cwd(), configured);
}

export function isPackagedRuntime(): boolean {
  return process.env.DMFORGE_PACKAGED === "1";
}

export function resolveAppPaths(): AppPaths {
  const mode: RuntimeMode = isPackagedRuntime() ? "packaged" : "development";
  const appRoot = configuredPath("DMFORGE_APP_ROOT", process.cwd());
  const runtime = configuredPath("DMFORGE_RUNTIME", path.join(appRoot, "runtime"), appRoot);
  const portable = process.env.DMFORGE_PORTABLE === "1";
  const defaultAppData =
    mode === "packaged"
      ? portable
        ? path.join(path.dirname(appRoot), "user-data")
        : path.join(
            process.env.LOCALAPPDATA?.trim() || path.join(os.homedir(), "AppData", "Local"),
            "DMForge",
          )
      : appRoot;
  const appData = configuredPath("DMFORGE_APP_DATA", defaultAppData, appRoot);
  const defaultPrivateStorage =
    mode === "packaged"
      ? path.join(appData, "storage", "private")
      : path.join(appRoot, "storage", "private");
  const privateStorage = configuredPath(
    "PRIVATE_STORAGE_PATH",
    defaultPrivateStorage,
    mode === "packaged" ? appData : appRoot,
  );
  const logs = path.join(appData, "logs");

  return {
    mode,
    appRoot,
    appData,
    database: path.join(appData, "data", "postgres"),
    privateStorage,
    documents: path.join(privateStorage, "documents"),
    documentUploads: path.join(privateStorage, "documents", "tmp"),
    imports: path.join(privateStorage, "imports"),
    pages: path.join(privateStorage, "pages"),
    logs,
    backups: path.join(appData, "backups"),
    userRuntime: path.join(appData, "runtime"),
    config: path.join(appData, "config"),
    configFile: path.join(appData, "config", "dmforge.json"),
    runtime,
    pdfWorkerExecutable: configuredPath(
      "DMFORGE_PDF_WORKER_EXE",
      path.join(runtime, "pdf-worker", "dmforge-pdf-worker.exe"),
      runtime,
    ),
    pdfWorkerScript: path.join(appRoot, "tools", "pdf_import", "process.py"),
    tesseractExecutable: configuredPath(
      "DMFORGE_TESSERACT_EXE",
      path.join(runtime, "tesseract", "tesseract.exe"),
      runtime,
    ),
    tessdata: configuredPath(
      "TESSDATA_PREFIX",
      path.join(runtime, "tesseract", "tessdata"),
      runtime,
    ),
    srdData: configuredPath(
      "DMFORGE_SRD_DATA_PATH",
      path.join(appRoot, "data", "srd-5.1"),
      appRoot,
    ),
  };
}

export async function ensureAppDirectories(paths = resolveAppPaths()): Promise<void> {
  await Promise.all(
    [
      paths.database,
      paths.documents,
      paths.documentUploads,
      paths.imports,
      paths.pages,
      paths.logs,
      paths.backups,
      paths.userRuntime,
      paths.config,
    ].map((directory) => mkdir(directory, { recursive: true })),
  );
}
