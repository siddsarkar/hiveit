import { describe, expect, it, vi } from "vitest";
import { HiveitError } from "./errors.ts";
import { createHttpTransport, parseRetryAfter } from "./transport.ts";
import type { WireBatch } from "./types.ts";

const batch: WireBatch = {
  events: [
    {
      event_id: "00000000-0000-4000-8000-000000000001",
      event: "signup",
      distinct_id: "u1",
      timestamp: "2026-09-10T12:00:00.000Z",
      properties: {},
    },
  ],
  sdk: { name: "test", version: "0" },
};

function fetchReturning(response: Response) {
  return vi.fn<typeof fetch>(async () => response);
}

describe("parseRetryAfter", () => {
  it("reads delay-seconds", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter(" 0 ")).toBe(0);
  });

  it("reads HTTP dates relative to now", () => {
    const now = Date.parse("2026-09-10T12:00:00Z");
    expect(parseRetryAfter("Thu, 10 Sep 2026 12:00:05 GMT", () => now)).toBe(5000);
    expect(parseRetryAfter("Thu, 10 Sep 2026 11:00:00 GMT", () => now)).toBe(0);
  });

  it("ignores garbage", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
  });
});

describe("createHttpTransport", () => {
  it("posts JSON with the write key as a bearer token", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 202 }));
    const transport = createHttpTransport({
      endpoint: "https://a.example/e",
      apiKey: "hvw_key",
      fetch: fetchImpl,
      timeoutMs: 1000,
    });

    await expect(transport.send(batch)).resolves.toEqual({ kind: "ok" });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://a.example/e");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "content-type": "application/json",
      authorization: "Bearer hvw_key",
    });
    expect(JSON.parse(String(init.body))).toEqual(batch);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("omits the authorization header when there is no key (proxy mode)", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 202 }));
    const transport = createHttpTransport({
      endpoint: "/api/hiveit/e",
      fetch: fetchImpl,
      timeoutMs: 1000,
    });
    await transport.send(batch);
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({ "content-type": "application/json" });
  });

  it("treats network failures as retryable", async () => {
    const transport = createHttpTransport({
      endpoint: "https://a.example/e",
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
      timeoutMs: 1000,
    });
    const outcome = await transport.send(batch);
    expect(outcome.kind).toBe("retry");
    if (outcome.kind === "retry") {
      expect(outcome.error.code).toBe("network_error");
      expect(outcome.retryAfterMs).toBeNull();
    }
  });

  it.each([429, 500, 503])("treats %s as retryable and reads Retry-After", async (status) => {
    const transport = createHttpTransport({
      endpoint: "https://a.example/e",
      fetch: fetchReturning(new Response("busy", { status, headers: { "retry-after": "2" } })),
      timeoutMs: 1000,
    });
    const outcome = await transport.send(batch);
    expect(outcome.kind).toBe("retry");
    if (outcome.kind === "retry") {
      expect(outcome.retryAfterMs).toBe(2000);
      expect(outcome.error.status).toBe(status);
      expect(outcome.error.message).toContain("busy");
    }
  });

  it.each([400, 401, 403, 413])(
    "rejects %s batches outright with the response detail",
    async (status) => {
      const body = JSON.stringify({ error: { code: "x", message: "nope" } });
      const transport = createHttpTransport({
        endpoint: "https://a.example/e",
        fetch: fetchReturning(new Response(body, { status })),
        timeoutMs: 1000,
      });
      const outcome = await transport.send(batch);
      expect(outcome.kind).toBe("reject");
      if (outcome.kind === "reject") {
        expect(outcome.error).toBeInstanceOf(HiveitError);
        expect(outcome.error.code).toBe("http_error");
        expect(outcome.error.status).toBe(status);
        expect(outcome.error.message).toContain("nope");
      }
    },
  );

  it("fails fast when no fetch is available", () => {
    expect(() =>
      createHttpTransport({
        endpoint: "https://a.example/e",
        fetch: undefined as unknown as typeof fetch,
        timeoutMs: 1000,
      }),
    ).not.toThrow();
    const original = globalThis.fetch;
    // @ts-expect-error simulating an environment without fetch
    globalThis.fetch = undefined;
    try {
      expect(() => createHttpTransport({ endpoint: "https://a.example/e", timeoutMs: 1 })).toThrow(
        HiveitError,
      );
    } finally {
      globalThis.fetch = original;
    }
  });
});
