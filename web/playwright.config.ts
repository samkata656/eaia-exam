import { defineConfig, devices } from "@playwright/test";

/** Smoke tests against the production build + a stub n8n. Needs Postgres migrated & seeded (see CI). */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /customer\.spec\.ts/ },
  ],
  webServer: [
    { command: "node tests/e2e/stub-n8n.mjs", url: "http://127.0.0.1:5679/healthz", reuseExistingServer: !process.env.CI, timeout: 10_000 },
    { command: "npm run start", url: "http://localhost:3000/api/health", reuseExistingServer: !process.env.CI, timeout: 60_000 },
  ],
});
