import "dotenv/config";
import { processPdfImportJob } from "../src/features/pdf-import/runner";
import { prisma } from "../src/lib/prisma";

const jobId = process.argv[2];
if (!jobId) throw new Error("Usage: tsx scripts/process-pdf-job.ts <job-id>");

processPdfImportJob(jobId)
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    await prisma.importJob.updateMany({
      where: { id: jobId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: error instanceof Error ? error.message : "Unknown PDF import failure.",
      },
    });
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
