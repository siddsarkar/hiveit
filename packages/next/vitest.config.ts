import { defineConfig } from "vitest/config";

// The route handler and the pageview rule are pure enough to test directly;
// the provider is covered end to end by the dashboard's Playwright suite and
// by the contract test against a real service.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/route.ts", "src/server.ts", "src/version.ts"],
      exclude: ["src/**/*.test.ts"],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up.
      thresholds: { lines: 100, functions: 100, branches: 95, statements: 100 },
    },
  },
});
