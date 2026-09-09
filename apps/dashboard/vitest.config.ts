import { defineConfig } from "vitest/config";

// Pure logic only (dates, formatting, chart maths, spec builders). The pages
// are covered end to end by Playwright against the compose stack.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/**/*.ts",
        "src/auth/session.ts",
        "src/components/charts/scale.ts",
        "src/components/charts/theme.ts",
      ],
      exclude: ["src/**/*.test.ts"],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up.
      thresholds: {
        lines: 97,
        functions: 97,
        branches: 96,
        statements: 97,
      },
    },
  },
});
