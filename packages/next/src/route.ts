export interface HiveitRouteOptions {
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

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export interface HiveitRoute {
  POST(request: Request): Promise<Response>;
}

/**
 * The route handler browsers post to. Mount it at
 * `app/api/hiveit/e/route.ts` and point the browser SDK at `/api/hiveit/e`:
 * events then travel first-party, so there is no CORS, no ad-blocked
 * third-party host, and the write key stays on the server.
 *
 * Batches are forwarded verbatim and the service's status and body are passed
 * back, so the SDK's retry logic behaves as if it had reached the service.
 */
export function createHiveitRoute(options: HiveitRouteOptions): HiveitRoute {
  const target = options.target.replace(/\/+$/, "");
  if (target.length === 0) {
    throw new TypeError("createHiveitRoute: target must be the service base URL");
  }
  if (typeof options.apiKey !== "string" || options.apiKey.length === 0) {
    throw new TypeError("createHiveitRoute: apiKey is required");
  }
  const endpoint = `${target}/e`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

  return {
    async POST(request: Request): Promise<Response> {
      const body = await request.text();
      if (body.length === 0) {
        return errorResponse(400, "bad_request", "Expected a JSON body");
      }
      // Measured in bytes, not characters: a multi-byte payload is bigger than it looks.
      if (new TextEncoder().encode(body).length > maxBodyBytes) {
        return errorResponse(413, "payload_too_large", "Batch is too large");
      }

      const headers: Record<string, string> = {
        "content-type": "application/json",
        authorization: `Bearer ${options.apiKey}`,
      };
      const requestId = request.headers.get("x-request-id");
      if (requestId !== null) {
        headers["x-request-id"] = requestId;
      }

      let upstream: Response;
      try {
        upstream = await (options.fetch ?? fetch)(endpoint, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return errorResponse(502, "upstream_unavailable", "Analytics service is unreachable");
      }

      const responseHeaders = new Headers();
      for (const name of FORWARDED_RESPONSE_HEADERS) {
        const value = upstream.headers.get(name);
        if (value !== null) {
          responseHeaders.set(name, value);
        }
      }
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: responseHeaders,
      });
    },
  };
}
