import "dotenv/config";
import { importSrdDataset, readSrdDataset } from "../src/features/compendium/importer";
import { prisma } from "../src/lib/prisma";

async function main() {
  const dataset = await readSrdDataset();
  const summary = await importSrdDataset(prisma, dataset);
  console.info(
    `Imported SRD 5.1: ${summary.monsters} monsters, ${summary.conditions} conditions, ${summary.equipment} equipment entries, ${summary.rules} rule articles.`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
