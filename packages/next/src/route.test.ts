import { describe, expect, it, vi } from "vitest";
import { createHiveitRoute } from "./route.ts";

const batch = {
  events: [
    {
      event_id: "00000000-0000-4000-8000-000000000001",
      event: "$pageview",
      distinct_id: "anon-1",
      timestamp: "2026-09-10T12:00:00.000Z",
      properties: { $pathname: "/pricing" },
    },
  ],
  sdk: { name: "@hiveit/next", version: "1.0.0" },
};

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://app.example/api/hiveit/e", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** Typed as fetch so the call log carries the real argument tuple. */
function stubFetch(response: Response) {
  return vi.fn<typeof fetch>(async () => response);
}

describe("createHiveitRoute", () => {
  it("forwards the batch with the write key and passes the response back", async () => {
    const upstream = stubFetch(
      new Response(JSON.stringify({ accepted: 1 }), {
        status: 202,
        headers: { "content-type": "application/json", "x-request-id": "trace-1" },
      }),
    );
    const route = createHiveitRoute({
      target: "http://hiveit:3000/",
      apiKey: "hvw_secret",
      fetch: upstream,
    });

    const response = await route.POST(post(batch, { "x-request-id": "trace-1" }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: 1 });
    expect(response.headers.get("x-request-id")).toBe("trace-1");

    const [url, init] = upstream.mock.calls[0] ?? [];
    expect(url).toBe("http://hiveit:3000/e");
    expect(init?.headers).toMatchObject({
      authorization: "Bearer hvw_secret",
      "content-type": "application/json",
      "x-request-id": "trace-1",
    });
    expect(JSON.parse(String(init?.body))).toEqual(batch);
  });

  it("passes upstream errors and retry hints through untouched", async () => {
    const route = createHiveitRoute({
      target: "http://hiveit:3000",
      apiKey: "k",
      fetch: stubFetch(
        new Response(JSON.stringify({ error: { code: "service_unavailable", message: "busy" } }), {
          status: 503,
          headers: { "content-type": "application/json", "retry-after": "1" },
        }),
      ),
    });

    const response = await route.POST(post(batch));
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("1");
    expect((await response.json()).error.code).toBe("service_unavailable");
  });

  it("rejects an empty or oversized body before contacting the service", async () => {
    const upstream = stubFetch(new Response(null, { status: 202 }));
    const route = createHiveitRoute({
      target: "http://hiveit:3000",
      apiKey: "k",
      fetch: upstream,
      maxBodyBytes: 32,
    });

    expect((await route.POST(post(""))).status).toBe(400);
    const big = await route.POST(post({ events: [{ padding: "x".repeat(200) }] }));
    expect(big.status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("measures the limit in bytes, not characters", async () => {
    const upstream = stubFetch(new Response(null, { status: 202 }));
    const route = createHiveitRoute({
      target: "http://hiveit:3000",
      apiKey: "k",
      fetch: upstream,
      // 10 four-byte emoji plus JSON quoting is over 20 bytes but under 20 characters.
      maxBodyBytes: 20,
    });
    expect((await route.POST(post("😀".repeat(10)))).status).toBe(413);
  });

  it("answers 502 when the service is unreachable", async () => {
    const route = createHiveitRoute({
      target: "http://hiveit:3000",
      apiKey: "k",
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    const response = await route.POST(post(batch));
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("upstream_unavailable");
  });

  it("accepts missing options at build time and answers 500 on the first request", async () => {
    // `next build` evaluates the route module without the deployment's
    // environment, so construction must not throw.
    const upstream = stubFetch(new Response(null, { status: 202 }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const options of [
        { target: "", apiKey: "k" },
        { target: undefined, apiKey: "k" },
        { target: "http://x", apiKey: "" },
        { target: "http://x", apiKey: undefined },
      ]) {
        const route = createHiveitRoute({ ...options, fetch: upstream });
        const response = await route.POST(post(batch));
        expect(response.status).toBe(500);
        expect((await response.json()).error.code).toBe("not_configured");
        // Reported once per route, not once per event batch.
        await route.POST(post(batch));
      }
      expect(upstream).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledTimes(4);
    } finally {
      error.mockRestore();
    }
  });
});
