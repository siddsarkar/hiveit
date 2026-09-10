import { Batcher, type QueueStorage } from "./batcher.ts";
import { HiveitError } from "./errors.ts";
import { buildWireEvent, type CaptureInput } from "./event.ts";
import { createHttpTransport, type Transport } from "./transport.ts";
import {
  ALIAS_PROPERTY,
  ANONYMOUS_DISTINCT_ID_PROPERTY,
  CREATE_ALIAS_EVENT,
  IDENTIFY_EVENT,
  type Properties,
  type SdkInfo,
  SET_PROPERTIES_PROPERTY,
} from "./types.ts";
import { type IdentityStore, UserClient } from "./user-client.ts";
import { VERSION } from "./version.ts";

export interface ClientOptions {
  /** Ingest endpoint (`https://analytics.example.com/e`) or a proxy route (`/api/hiveit/e`). */
  readonly endpoint: string;
  /** Write key (`hvw_...`). Omit when sending through a proxy that adds it. */
  readonly apiKey?: string | undefined;
  readonly flushAt?: number | undefined;
  readonly flushIntervalMs?: number | undefined;
  readonly maxQueueSize?: number | undefined;
  readonly maxRetries?: number | undefined;
  readonly retryBaseMs?: number | undefined;
  readonly retryMaxMs?: number | undefined;
  readonly requestTimeoutMs?: number | undefined;
  /** Persists the queue across restarts or page loads. */
  readonly storage?: QueueStorage | undefined;
  /** Receives every problem the client swallows. Defaults to console.error. */
  readonly onError?: ((error: HiveitError) => void) | undefined;
  /** Adapters identify themselves here; defaults to this package. */
  readonly sdk?: SdkInfo | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly now?: (() => Date) | undefined;
  readonly generateId?: (() => string) | undefined;
  readonly random?: (() => number) | undefined;
  /** Replaces the HTTP transport entirely (tests, custom protocols). */
  readonly transport?: Transport | undefined;
}

export interface IdentifyInput {
  readonly distinctId: string;
  /** The anonymous id this user had before; the service merges the two persons. */
  readonly anonymousId?: string | undefined;
  /** Person properties to set (`$set`). */
  readonly properties?: Properties | undefined;
}

export interface AliasInput {
  readonly distinctId: string;
  /** Another id that should resolve to the same person. */
  readonly alias: string;
}

export interface UserClientOptions {
  readonly store?: IdentityStore | undefined;
}

export const CLIENT_DEFAULTS = {
  flushAt: 20,
  flushIntervalMs: 1000,
  maxQueueSize: 1000,
  maxRetries: 5,
  retryBaseMs: 500,
  retryMaxMs: 30_000,
  requestTimeoutMs: 10_000,
} as const;

export const DEFAULT_SDK: SdkInfo = { name: "@hiveit/core", version: VERSION };

function requirePositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new HiveitError("invalid_argument", `${name} must be a positive integer`);
  }
  return value;
}

/** RFC 4122 v4 via Web Crypto, falling back to Math.random where randomUUID is unavailable (insecure contexts). */
export function defaultGenerateId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const nibble = char === "x" ? random : (random & 0x3) | 0x8;
    return nibble.toString(16);
  });
}

function defaultOnError(error: HiveitError): void {
  console.error(`[hiveit] ${error.code}: ${error.message}`);
}

/**
 * The transport-level client: explicit distinct ids on every call, which is
 * what servers want. For a single end user (browser, one request), wrap it
 * with `client.user()`.
 */
export class HiveitClient {
  private readonly batcher: Batcher;
  private readonly now: () => Date;
  private readonly generateId: () => string;
  private readonly onError: (error: HiveitError) => void;

  constructor(options: ClientOptions) {
    if (typeof options.endpoint !== "string" || options.endpoint.length === 0) {
      throw new HiveitError("invalid_argument", "endpoint is required");
    }
    const flushAt = requirePositiveInteger(options.flushAt ?? CLIENT_DEFAULTS.flushAt, "flushAt");
    const maxQueueSize = requirePositiveInteger(
      options.maxQueueSize ?? CLIENT_DEFAULTS.maxQueueSize,
      "maxQueueSize",
    );
    if (maxQueueSize < flushAt) {
      throw new HiveitError("invalid_argument", "maxQueueSize must be at least flushAt");
    }
    this.now = options.now ?? (() => new Date());
    this.generateId = options.generateId ?? defaultGenerateId;
    this.onError = options.onError ?? defaultOnError;
    const transport =
      options.transport ??
      createHttpTransport({
        endpoint: options.endpoint,
        apiKey: options.apiKey,
        fetch: options.fetch,
        timeoutMs: requirePositiveInteger(
          options.requestTimeoutMs ?? CLIENT_DEFAULTS.requestTimeoutMs,
          "requestTimeoutMs",
        ),
      });
    this.batcher = new Batcher(
      transport,
      options.sdk ?? DEFAULT_SDK,
      {
        flushAt,
        flushIntervalMs: requirePositiveInteger(
          options.flushIntervalMs ?? CLIENT_DEFAULTS.flushIntervalMs,
          "flushIntervalMs",
        ),
        maxQueueSize,
        maxRetries: requirePositiveInteger(
          options.maxRetries ?? CLIENT_DEFAULTS.maxRetries,
          "maxRetries",
        ),
        retryBaseMs: requirePositiveInteger(
          options.retryBaseMs ?? CLIENT_DEFAULTS.retryBaseMs,
          "retryBaseMs",
        ),
        retryMaxMs: requirePositiveInteger(
          options.retryMaxMs ?? CLIENT_DEFAULTS.retryMaxMs,
          "retryMaxMs",
        ),
      },
      {
        onDrop: (events, error) => {
          this.onError(
            new HiveitError(
              "events_dropped",
              `${events.length} event(s) dropped: ${error.message}`,
              {
                cause: error,
                status: error.status,
                droppedCount: events.length,
              },
            ),
          );
        },
        onError: (error) => this.onError(error),
        random: options.random ?? Math.random,
        storage: options.storage ?? null,
      },
    );
  }

  /** Number of events waiting to be delivered. */
  get queueSize(): number {
    return this.batcher.size;
  }

  /** Records an event. Invalid input is reported through onError, never thrown. */
  capture(input: CaptureInput): void {
    let event: ReturnType<typeof buildWireEvent>;
    try {
      event = buildWireEvent(input, { now: this.now, generateId: this.generateId });
    } catch (error) {
      this.reportError(
        error instanceof HiveitError
          ? error
          : new HiveitError("invalid_argument", "invalid event", { cause: error }),
      );
      return;
    }
    this.batcher.enqueue(event);
  }

  /** Declares who `distinctId` is: sets person properties and merges a prior anonymous id into them. */
  identify(input: IdentifyInput): void {
    const properties: Properties = {};
    if (input.anonymousId !== undefined && input.anonymousId !== input.distinctId) {
      properties[ANONYMOUS_DISTINCT_ID_PROPERTY] = input.anonymousId;
    }
    if (input.properties !== undefined) {
      properties[SET_PROPERTIES_PROPERTY] = input.properties;
    }
    this.capture({ event: IDENTIFY_EVENT, distinctId: input.distinctId, properties });
  }

  /** Makes `alias` resolve to the same person as `distinctId`. */
  alias(input: AliasInput): void {
    this.capture({
      event: CREATE_ALIAS_EVENT,
      distinctId: input.distinctId,
      properties: { [ALIAS_PROPERTY]: input.alias },
    });
  }

  /** A stateful view for one end user: tracks the current identity, handles identify/reset. */
  user(options: UserClientOptions = {}): UserClient {
    return new UserClient(this, { store: options.store, generateId: this.generateId });
  }

  /** Delivers everything queued so far (with retries). Safe to call any time. */
  flush(): Promise<void> {
    return this.batcher.flush();
  }

  /** Final delivery attempt, then refuses new events. Call before the process exits. */
  shutdown(): Promise<void> {
    return this.batcher.close();
  }

  /** For adapters: routes an error through the configured handler. */
  reportError(error: HiveitError): void {
    try {
      this.onError(error);
    } catch {
      // A throwing error handler must not take the application down.
    }
  }
}
