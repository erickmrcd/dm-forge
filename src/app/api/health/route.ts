import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { ensureAppDirectories, isPackagedRuntime, resolveAppPaths } from "@/lib/app-paths";
import { prisma } from "@/lib/prisma";
import { DMFORGE_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET() {
  const paths = resolveAppPaths();
  let database: "ok" | "error" = "error";
  let storage: "ok" | "error" = "error";
  let pdfWorker: "ok" | "error" | "development" = "development";
  let ocr: "ok" | "error" | "development" = "development";

  try {
    await prisma.$queryRaw`SELECT 1`;
    database = "ok";
  } catch {
    database = "error";
  }

  try {
    await ensureAppDirectories(paths);
    await access(paths.privateStorage, constants.R_OK | constants.W_OK);
    storage = "ok";
  } catch {
    storage = "error";
  }

  if (isPackagedRuntime()) {
    try {
      await access(paths.pdfWorkerExecutable, constants.X_OK);
      pdfWorker = "ok";
    } catch {
      pdfWorker = "error";
    }
    try {
      await Promise.all(
        ["eng.traineddata", "spa.traineddata", "osd.traineddata"].map((language) =>
          access(path.join(/* turbopackIgnore: true */ paths.tessdata, language), constants.R_OK),
        ),
      );
      await access(paths.tesseractExecutable, constants.X_OK);
      ocr = "ok";
    } catch {
      ocr = "error";
    }
  }

  const ready =
    database === "ok" &&
    storage === "ok" &&
    (!isPackagedRuntime() || (pdfWorker === "ok" && ocr === "ok"));
  return NextResponse.json(
    {
      status: ready ? "ok" : "error",
      version: DMFORGE_VERSION,
      application: "ok",
      database,
      storage,
      pdfWorker,
      ocr,
    },
    { status: ready ? 200 : 503 },
  );
}
