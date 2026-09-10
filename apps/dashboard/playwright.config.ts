import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run against a real stack (`docker compose up`), never a
 * dev server: HIVEIT_URL is the API origin that also serves the dashboard,
 * HIVEIT_ADMIN_TOKEN lets the test create its own project.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.HIVEIT_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
