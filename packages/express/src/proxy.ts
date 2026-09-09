import express, { type Router } from "express";

export interface HiveitProxyOptions {
  /** Base URL of the hiveit service, e.g. `http://hiveit:3000`. */
  readonly target: string;
  /** Write key added to every forwarded batch so it never ships to browsers. */
  readonly apiKey: string;
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
  readonly maxBodyBytes?: number | undefined;
}

const DEFAULT_TIMEOUT_MS = 10_000;
/** Matches the service's own ingest body limit. */
const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024;
const FORWARDED_RESPONSE_HEADERS = ["content-type", "retry-after", "x-request-id"] as const;

function serializeBody(body: unknown): string | null {
  if (Buffer.isBuffer(body)) {
    return body.toString("utf8");
  }
  // A JSON body parser mounted earlier already consumed the stream.
  if (typeof body === "object" && body !== null) {
    return JSON.stringify(body);
  }
  return null;
}

/**
 * Mount under any prefix (`app.use("/api/hiveit", hiveitProxy(...))`) and
 * point the browser SDK at `<prefix>/e`. Batches are forwarded verbatim with
 * the write key attached; the service's status and body are passed back, so
 * the browser SDK's retry logic behaves as if it talked to the service.
 */
export function hiveitProxy(options: HiveitProxyOptions): Router {
  const target = options.target.replace(/\/+$/, "");
  if (target.length === 0) {
    throw new TypeError("hiveitProxy: target must be the service base URL");
  }
  if (typeof options.apiKey !== "string" || options.apiKey.length === 0) {
    throw new TypeError("hiveitProxy: apiKey is required");
  }
  const endpoint = `${target}/e`;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const router = express.Router();
  router.post(
    "/e",
    express.raw({
      type: "application/json",
      limit: options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
    }),
    async (req, res) => {
      const body = serializeBody(req.body);
      if (body === null) {
        res.status(400).json({
          error: { code: "bad_request", message: "Expected a JSON body" },
        });
        return;
      }
      const headers: Record<string, string> = {
        "content-type": "application/json",
        authorization: `Bearer ${options.apiKey}`,
      };
      const requestId = req.get("x-request-id");
      if (requestId !== undefined) {
        headers["x-request-id"] = requestId;
      }

      let upstream: Response;
      try {
        upstream = await fetchImpl(endpoint, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        res.status(502).json({
          error: { code: "upstream_unavailable", message: "Analytics service is unreachable" },
        });
        return;
      }

      const text = await upstream.text();
      res.status(upstream.status);
      for (const name of FORWARDED_RESPONSE_HEADERS) {
        const value = upstream.headers.get(name);
        if (value !== null) {
          res.set(name, value);
        }
      }
      res.send(text);
    },
  );
  return router;
}
