import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

if (existsSync(".env")) process.loadEnvFile(".env");
const packaged = process.env.DMFORGE_PACKAGED === "1";

export default defineConfig({
  schema: packaged ? "schema.prisma" : "prisma/schema.prisma",
  migrations: {
    path: packaged ? "migrations" : "prisma/migrations",
    seed: packaged ? undefined : "tsx prisma/seed.ts",
  },
  datasource: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://dmforge:dmforge@localhost:5432/dmforge?schema=public",
  },
});
