import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveAppPaths } from "../src/lib/app-paths";

const originalEnvironment = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnvironment };
});

describe("runtime paths", () => {
  it("keeps development storage inside the repository by default", () => {
    delete process.env.DMFORGE_PACKAGED;
    delete process.env.PRIVATE_STORAGE_PATH;
    const paths = resolveAppPaths();
    expect(paths.mode).toBe("development");
    expect(paths.privateStorage).toBe(path.resolve("storage/private"));
  });

  it("places packaged user data outside the application root", () => {
    process.env.DMFORGE_PACKAGED = "1";
    process.env.DMFORGE_APP_ROOT = "C:\\Program\\DMForge\\app";
    process.env.DMFORGE_APP_DATA = "C:\\Users\\DM\\AppData\\Local\\DMForge";
    delete process.env.PRIVATE_STORAGE_PATH;
    const paths = resolveAppPaths();
    expect(paths.mode).toBe("packaged");
    expect(paths.privateStorage).toBe(
      path.normalize("C:\\Users\\DM\\AppData\\Local\\DMForge\\storage\\private"),
    );
    expect(paths.database).toBe(
      path.normalize("C:\\Users\\DM\\AppData\\Local\\DMForge\\data\\postgres"),
    );
  });

  it("uses explicit packaged worker and OCR paths", () => {
    process.env.DMFORGE_PACKAGED = "1";
    process.env.DMFORGE_RUNTIME = "D:\\DMForge\\runtime";
    const paths = resolveAppPaths();
    expect(paths.pdfWorkerExecutable).toBe(
      path.normalize("D:\\DMForge\\runtime\\pdf-worker\\dmforge-pdf-worker.exe"),
    );
    expect(paths.tesseractExecutable).toBe(
      path.normalize("D:\\DMForge\\runtime\\tesseract\\tesseract.exe"),
    );
  });
});
