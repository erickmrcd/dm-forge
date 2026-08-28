import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.runtime-cache/**",
      "**/dist/**",
      "**/packaging/prisma-cli/node_modules/**",
    ],
  },
});
