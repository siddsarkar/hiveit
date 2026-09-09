import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up.
      thresholds: {
        lines: 99,
        functions: 98,
        branches: 98,
        statements: 99,
      },
    },
  },
});
