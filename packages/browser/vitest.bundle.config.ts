import { defineConfig } from "vitest/config";

// Runs against dist/, so it needs `pnpm --filter @hiveit/browser build` first.
// Kept out of the unit run because those import the source, not the bundle.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"] },
});
