import { defineConfig } from "vitest/config";

// The gate is pure over inputs it is handed; only the git shell-outs and the
// process entrypoint are exercised by the CI run itself rather than here.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/cli.ts", "src/git.ts"],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up.
      thresholds: { lines: 100, functions: 100, branches: 93, statements: 100 },
    },
  },
});
