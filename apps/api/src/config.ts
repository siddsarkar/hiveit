import { z } from "zod";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
const SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const booleanString = z.enum(["true", "false"]).transform((value) => value === "true");
const positiveInt = z.coerce.number().int().positive();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HIVEIT_HOST: z.string().min(1).default("0.0.0.0"),
  HIVEIT_PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
  HIVEIT_LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  HIVEIT_LOG_PRETTY: booleanString.default(false),
  HIVEIT_TRUST_PROXY: booleanString.default(false),
  HIVEIT_POSTGRES_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  HIVEIT_CLICKHOUSE_URL: z.url({ protocol: /^https?$/ }),
  HIVEIT_CLICKHOUSE_USER: z.string().min(1).default("default"),
  HIVEIT_CLICKHOUSE_PASSWORD: z.string().default(""),
  HIVEIT_CLICKHOUSE_DATABASE: z.string().regex(SQL_IDENTIFIER).default("hiveit"),
  HIVEIT_ADMIN_TOKEN: z.string().min(32),
  HIVEIT_API_KEY_CACHE_TTL_MS: positiveInt.max(3_600_000).default(60_000),
  HIVEIT_INGEST_MAX_EVENTS_PER_REQUEST: positiveInt.max(10_000).default(500),
  HIVEIT_INGEST_FLUSH_INTERVAL_MS: positiveInt.max(60_000).default(1000),
  HIVEIT_INGEST_FLUSH_BATCH_SIZE: positiveInt.max(100_000).default(1000),
  HIVEIT_INGEST_MAX_BUFFERED_EVENTS: positiveInt.default(100_000),
  HIVEIT_IDENTITY_MIRROR_POLL_MS: positiveInt.min(100).max(600_000).default(5000),
  HIVEIT_IDENTITY_MIRROR_OVERLAP_MS: z.coerce.number().int().min(0).max(3_600_000).default(60_000),
  // Per key. A proxy route funnels a whole site through one write key, so this
  // is a site-level budget: 50 requests/s of up to 500 events each by default.
  HIVEIT_RATE_LIMIT_MAX: positiveInt.default(3000),
  HIVEIT_RATE_LIMIT_WINDOW_MS: positiveInt.min(1000).default(60_000),
  /** Directory holding the built dashboard (Next.js static export). Unset: API only. */
  HIVEIT_DASHBOARD_DIR: z.string().min(1).optional(),
  /** Comma-separated browser origins allowed to call the API directly (dashboard hosted elsewhere). */
  HIVEIT_CORS_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
});

export type LogLevel = (typeof LOG_LEVELS)[number];
export type Environment = "development" | "test" | "production";

export interface Config {
  readonly env: Environment;
  readonly server: {
    readonly host: string;
    readonly port: number;
    readonly logLevel: LogLevel;
    readonly prettyLogs: boolean;
    readonly trustProxy: boolean;
  };
  readonly postgres: {
    readonly url: string;
  };
  readonly clickhouse: {
    readonly url: string;
    readonly username: string;
    readonly password: string;
    readonly database: string;
  };
  readonly admin: {
    readonly token: string;
  };
  readonly auth: {
    readonly apiKeyCacheTtlMs: number;
  };
  readonly ingest: {
    readonly maxEventsPerRequest: number;
    readonly flushIntervalMs: number;
    readonly flushBatchSize: number;
    readonly maxBufferedEvents: number;
  };
  readonly identity: {
    readonly mirrorPollIntervalMs: number;
    readonly mirrorOverlapMs: number;
  };
  readonly rateLimit: {
    readonly max: number;
    readonly windowMs: number;
  };
  readonly dashboard: {
    /** Absolute or cwd-relative path of the static export, or null to serve the API only. */
    readonly dir: string | null;
  };
  readonly cors: {
    readonly origins: readonly string[];
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * Parses process environment into a structured, validated config. Throws a
 * ConfigError whose message names the offending variables but never echoes
 * their values, so it is safe to print at startup.
 */
export function loadConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  const parsed = result.data;
  return {
    env: parsed.NODE_ENV,
    server: {
      host: parsed.HIVEIT_HOST,
      port: parsed.HIVEIT_PORT,
      logLevel: parsed.HIVEIT_LOG_LEVEL,
      prettyLogs: parsed.HIVEIT_LOG_PRETTY,
      trustProxy: parsed.HIVEIT_TRUST_PROXY,
    },
    postgres: {
      url: parsed.HIVEIT_POSTGRES_URL,
    },
    clickhouse: {
      url: parsed.HIVEIT_CLICKHOUSE_URL,
      username: parsed.HIVEIT_CLICKHOUSE_USER,
      password: parsed.HIVEIT_CLICKHOUSE_PASSWORD,
      database: parsed.HIVEIT_CLICKHOUSE_DATABASE,
    },
    admin: {
      token: parsed.HIVEIT_ADMIN_TOKEN,
    },
    auth: {
      apiKeyCacheTtlMs: parsed.HIVEIT_API_KEY_CACHE_TTL_MS,
    },
    ingest: {
      maxEventsPerRequest: parsed.HIVEIT_INGEST_MAX_EVENTS_PER_REQUEST,
      flushIntervalMs: parsed.HIVEIT_INGEST_FLUSH_INTERVAL_MS,
      flushBatchSize: parsed.HIVEIT_INGEST_FLUSH_BATCH_SIZE,
      maxBufferedEvents: parsed.HIVEIT_INGEST_MAX_BUFFERED_EVENTS,
    },
    identity: {
      mirrorPollIntervalMs: parsed.HIVEIT_IDENTITY_MIRROR_POLL_MS,
      mirrorOverlapMs: parsed.HIVEIT_IDENTITY_MIRROR_OVERLAP_MS,
    },
    rateLimit: {
      max: parsed.HIVEIT_RATE_LIMIT_MAX,
      windowMs: parsed.HIVEIT_RATE_LIMIT_WINDOW_MS,
    },
    dashboard: {
      dir: parsed.HIVEIT_DASHBOARD_DIR ?? null,
    },
    cors: {
      origins: parsed.HIVEIT_CORS_ORIGINS,
    },
  };
}
