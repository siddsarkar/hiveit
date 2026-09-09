import { defineConfig } from "vitest/config";

// The DOM-facing pieces take their window, storage and elements as arguments,
// so they are testable with plain objects; the wiring is covered by the
// contract test against a real service.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/script.ts"],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up.
      thresholds: { lines: 99, functions: 96, branches: 92, statements: 99 },
    },
  },
});
