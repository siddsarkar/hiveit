import { defineConfig } from "vitest/config";

// Everything with a network or a model behind it has an interface and a fake;
// the loop is tested against the fakes. The real Claude, GitHub and Notion
// adapters are exercised by the local end-to-end run, not here.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/testing/**", "src/cli.ts", "src/composition.ts"],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up.
      thresholds: { lines: 97, functions: 95, branches: 84, statements: 97 },
    },
  },
});
