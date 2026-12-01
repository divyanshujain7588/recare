import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a production build on port 3200 with its own database (prisma/e2e.db),
 * seeded with the office demo data. The dev database is never touched.
 *
 *   npm run test:e2e
 */
const PORT = 3200;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: "file:./e2e.db",
      DEMO_MODE: "true",
      SHOW_DEMO_LOGINS: "true",
      WHATSAPP_PROVIDER: "mock",
      AUTH_SECRET: "e2e-only-secret",
      // Smart voice talks to the fake Gemini in e2e/gemini-mock.ts, never to Google.
      GEMINI_API_KEY: "e2e-fake-key",
      GEMINI_API_BASE: "http://127.0.0.1:3299",
    },
  },
});
