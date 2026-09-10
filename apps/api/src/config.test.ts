import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

const REQUIRED = {
  HIVEIT_POSTGRES_URL: "postgres://user:pass@localhost:5432/hiveit",
  HIVEIT_CLICKHOUSE_URL: "http://localhost:8123",
  HIVEIT_ADMIN_TOKEN: "a".repeat(32),
};

function errorMessage(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.message;
    }
    throw error;
  }
  throw new Error("expected loadConfig to throw");
}

describe("loadConfig", () => {
  it("applies documented defaults", () => {
    const config = loadConfig(REQUIRED);
    expect(config.env).toBe("development");
    expect(config.server).toEqual({
      host: "0.0.0.0",
      port: 3000,
      logLevel: "info",
      prettyLogs: false,
      trustProxy: false,
    });
    expect(config.clickhouse).toEqual({
      url: "http://localhost:8123",
      username: "default",
      password: "",
      database: "hiveit",
    });
    expect(config.ingest).toEqual({
      maxEventsPerRequest: 500,
      flushIntervalMs: 1000,
      flushBatchSize: 1000,
      maxBufferedEvents: 100_000,
    });
    expect(config.identity).toEqual({ mirrorPollIntervalMs: 5000, mirrorOverlapMs: 60_000 });
    expect(config.rateLimit).toEqual({ max: 3000, windowMs: 60_000 });
    expect(config.dashboard).toEqual({ dir: null });
    expect(config.cors).toEqual({ origins: [] });
  });

  it("coerces numbers and booleans from strings", () => {
    const config = loadConfig({
      ...REQUIRED,
      HIVEIT_PORT: "8080",
      HIVEIT_TRUST_PROXY: "true",
      HIVEIT_INGEST_FLUSH_BATCH_SIZE: "250",
    });
    expect(config.server.port).toBe(8080);
    expect(config.server.trustProxy).toBe(true);
    expect(config.ingest.flushBatchSize).toBe(250);
  });

  it("parses the CORS origin list", () => {
    expect(
      loadConfig({
        ...REQUIRED,
        HIVEIT_CORS_ORIGINS: " http://localhost:3001, https://app.example ",
      }).cors.origins,
    ).toEqual(["http://localhost:3001", "https://app.example"]);
    expect(loadConfig({ ...REQUIRED, HIVEIT_CORS_ORIGINS: "" }).cors.origins).toEqual([]);
    expect(loadConfig({ ...REQUIRED, HIVEIT_DASHBOARD_DIR: "/srv/dashboard" }).dashboard.dir).toBe(
      "/srv/dashboard",
    );
  });

  it("ignores unrelated environment variables", () => {
    expect(() => loadConfig({ ...REQUIRED, PATH: "/usr/bin", HOME: "/home/x" })).not.toThrow();
  });

  it("names invalid variables without echoing their values", () => {
    const message = errorMessage({ ...REQUIRED, HIVEIT_ADMIN_TOKEN: "too-short-secret" });
    expect(message).toContain("HIVEIT_ADMIN_TOKEN");
    expect(message).not.toContain("too-short-secret");
  });

  it("rejects a missing required variable", () => {
    const { HIVEIT_POSTGRES_URL: _omitted, ...env } = REQUIRED;
    expect(errorMessage(env)).toContain("HIVEIT_POSTGRES_URL");
  });

  it("rejects a non-postgres connection url", () => {
    expect(errorMessage({ ...REQUIRED, HIVEIT_POSTGRES_URL: "mysql://localhost/db" })).toContain(
      "HIVEIT_POSTGRES_URL",
    );
  });

  it("rejects an unsafe clickhouse database identifier", () => {
    expect(errorMessage({ ...REQUIRED, HIVEIT_CLICKHOUSE_DATABASE: "hive it; DROP" })).toContain(
      "HIVEIT_CLICKHOUSE_DATABASE",
    );
  });

  it("rejects out-of-range numbers", () => {
    expect(errorMessage({ ...REQUIRED, HIVEIT_PORT: "70000" })).toContain("HIVEIT_PORT");
    expect(errorMessage({ ...REQUIRED, HIVEIT_RATE_LIMIT_WINDOW_MS: "10" })).toContain(
      "HIVEIT_RATE_LIMIT_WINDOW_MS",
    );
  });
});
