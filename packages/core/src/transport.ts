import { HiveitError } from "./errors.ts";
import type { WireBatch } from "./types.ts";

export type SendOutcome =
  | { readonly kind: "ok" }
  | { readonly kind: "retry"; readonly error: HiveitError; readonly retryAfterMs: number | null }
  | { readonly kind: "reject"; readonly error: HiveitError };

/** Delivers one batch. Implementations decide what is retryable; the batcher decides when. */
export interface Transport {
  send(batch: WireBatch): Promise<SendOutcome>;
}

export interface HttpTransportOptions {
  /** Full URL of the ingest endpoint or of a proxy route that forwards to it. */
  readonly endpoint: string;
  /** Write key. Omit when a server-side proxy adds it. */
  readonly apiKey?: string | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs: number;
}

const MAX_ERROR_BODY_CHARS = 512;

/** `Retry-After` as milliseconds, from either the delay-seconds or the HTTP-date form. */
export function parseRetryAfter(
  header: string | null,
  now: () => number = Date.now,
): number | null {
  if (header === null) {
    return null;
  }
  const value = header.trim();
  if (/^\d+$/.test(value)) {
    return Number(value) * 1000;
  }
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now());
}

async function describeFailure(endpoint: string, response: Response): Promise<string> {
  let detail = "";
  try {
    const text = await response.text();
    detail = text.slice(0, MAX_ERROR_BODY_CHARS);
  } catch {
    // The status code alone is enough to act on.
  }
  return detail.length > 0
    ? `${endpoint} responded ${response.status}: ${detail}`
    : `${endpoint} responded ${response.status}`;
}

export function createHttpTransport(options: HttpTransportOptions): Transport {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new HiveitError("invalid_argument", "fetch is not available; pass one via options.fetch");
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.apiKey !== undefined) {
    headers.authorization = `Bearer ${options.apiKey}`;
  }

  return {
    async send(batch) {
      let response: Response;
      try {
        response = await fetchImpl(options.endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(options.timeoutMs),
        });
      } catch (cause) {
        return {
          kind: "retry",
          error: new HiveitError("network_error", `request to ${options.endpoint} failed`, {
            cause,
          }),
          retryAfterMs: null,
        };
      }
      if (response.ok) {
        return { kind: "ok" };
      }
      const error = new HiveitError(
        "http_error",
        await describeFailure(options.endpoint, response),
        {
          status: response.status,
        },
      );
      if (response.status === 429 || response.status >= 500) {
        return {
          kind: "retry",
          error,
          retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
        };
      }
      // 4xx other than 429: the batch itself is unacceptable and will never succeed.
      return { kind: "reject", error };
    },
  };
}
