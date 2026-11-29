import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Integration tests share one SQLite file, so run files one at a time.
    fileParallelism: false,
    env: { DATABASE_URL: "file:./test.db" },
    testTimeout: 20_000,
  },
});
