import { defineConfig } from "vitest/config";

// Runs against real Postgres and ClickHouse. The suite refuses to run without
// HIVEIT_TEST_POSTGRES_URL and HIVEIT_TEST_CLICKHOUSE_URL rather than silently
// skipping, so a green run always means the adapters were exercised.
export default defineConfig({
  test: {
    include: ["test/integration/**/*.test.ts"],
    globalSetup: ["test/integration/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Each file provisions its own throwaway database; files can run in parallel.
    fileParallelism: true,
  },
});
