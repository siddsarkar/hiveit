export interface IntegrationEnv {
  /** Admin connection; each test file creates and drops its own database on this server. */
  readonly postgresUrl: string;
  /** HTTP URL, credentials in the userinfo part, e.g. http://hiveit:hiveit@localhost:8123 */
  readonly clickhouseUrl: string;
}

export function integrationEnv(): IntegrationEnv {
  const postgresUrl = process.env.HIVEIT_TEST_POSTGRES_URL;
  const clickhouseUrl = process.env.HIVEIT_TEST_CLICKHOUSE_URL;
  if (!postgresUrl || !clickhouseUrl) {
    throw new Error(
      "Integration tests need HIVEIT_TEST_POSTGRES_URL and HIVEIT_TEST_CLICKHOUSE_URL. " +
        "Start the databases with `docker compose up -d postgres clickhouse` and export e.g.\n" +
        "  HIVEIT_TEST_POSTGRES_URL=postgres://hiveit:hiveit@localhost:5433/hiveit\n" +
        "  HIVEIT_TEST_CLICKHOUSE_URL=http://hiveit:hiveit@localhost:8123",
    );
  }
  return { postgresUrl, clickhouseUrl };
}
