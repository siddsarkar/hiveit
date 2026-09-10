import { defineConfig } from "vitest/config";

// Unit and API tests: no external services. Integration tests against real
// Postgres/ClickHouse live in vitest.integration.config.ts.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/api/**/*.test.ts", "test/contract/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Test doubles, database adapters and production wiring are exercised by
      // the integration suite and the compose smoke test, not by unit tests.
      exclude: [
        "src/**/*.test.ts",
        "src/testing/**",
        "src/index.ts",
        "src/composition.ts",
        "src/observability/logger.ts",
        "src/infra/**",
        "src/modules/events/clickhouse-event-store.ts",
        "src/modules/projects/postgres-repository.ts",
        "src/modules/identity/postgres-repository.ts",
        "src/modules/identity/clickhouse-mirror.ts",
        "src/modules/reports/postgres-repository.ts",
      ],
      reporter: ["text-summary", "lcov"],
      // Ratchet: these numbers may only go up. Raise them when coverage rises.
      thresholds: {
        lines: 98,
        functions: 98,
        branches: 93,
        statements: 98,
      },
    },
  },
});
