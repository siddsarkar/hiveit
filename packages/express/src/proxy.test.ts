import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hiveitProxy } from "./proxy.ts";
import {
  type RunningServer,
  startExpress,
  startUpstreamStub,
  type UpstreamStub,
} from "./test-support.ts";

const batch = {
  events: [
    {
      event_id: "00000000-0000-4000-8000-000000000001",
      event: "page_view",
      distinct_id: "anon-1",
      timestamp: "2026-09-10T12:00:00.000Z",
      properties: { path: "/" },
    },
  ],
  sdk: { name: "@hiveit/browser", version: "0.0.0" },
};

describe("hiveitProxy", () => {
  let upstream: UpstreamStub;
  const servers: RunningServer[] = [];

  beforeEach(async () => {
    upstream = await startUpstreamStub();
  });

  afterEach(async () => {
    await Promise.all([upstream.close(), ...servers.splice(0).map((server) => server.close())]);
  });

  async function startApp(configure?: (app: express.Express) => void): Promise<RunningServer> {
    const app = express();
    configure?.(app);
    app.use("/api/hiveit", hiveitProxy({ target: `${upstream.url}/`, apiKey: "hvw_secret" }));
    const server = await startExpress(app);
    servers.push(server);
    return server;
  }

  it("forwards the raw batch with the write key and passes the response back", async () => {
    const server = await startApp();
    const response = await fetch(`${server.url}/api/hiveit/e`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": "trace-1" },
      body: JSON.stringify(batch),
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: 1 });
    expect(upstream.requests).toHaveLength(1);
    const forwarded = upstream.requests[0];
    expect(forwarded?.url).toBe("/e");
    expect(forwarded?.headers.authorization).toBe("Bearer hvw_secret");
    expect(forwarded?.headers["content-type"]).toBe("application/json");
    expect(forwarded?.headers["x-request-id"]).toBe("trace-1");
    expect(JSON.parse(forwarded?.body ?? "")).toEqual(batch);
  });

  it("still forwards when a JSON body parser ran first", async () => {
    const server = await startApp((app) => app.use(express.json()));
    const response = await fetch(`${server.url}/api/hiveit/e`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(batch),
    });
    expect(response.status).toBe(202);
    expect(JSON.parse(upstream.requests[0]?.body ?? "")).toEqual(batch);
  });

  it("passes upstream errors and retry hints through untouched", async () => {
    upstream.respond = {
      status: 503,
      body: JSON.stringify({ error: { code: "service_unavailable", message: "backlogged" } }),
      headers: { "retry-after": "1" },
    };
    const server = await startApp();
    const response = await fetch(`${server.url}/api/hiveit/e`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(batch),
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("1");
    expect(await response.json()).toEqual({
      error: { code: "service_unavailable", message: "backlogged" },
    });
  });

  it("rejects requests without a JSON body before contacting the service", async () => {
    const server = await startApp();
    const response = await fetch(`${server.url}/api/hiveit/e`, { method: "POST" });
    expect(response.status).toBe(400);
    expect(upstream.requests).toEqual([]);
  });

  it("answers 502 when the service is unreachable", async () => {
    const app = express();
    app.use(
      "/api/hiveit",
      hiveitProxy({ target: "http://127.0.0.1:9", apiKey: "k", timeoutMs: 500 }),
    );
    const server = await startExpress(app);
    servers.push(server);
    const response = await fetch(`${server.url}/api/hiveit/e`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(batch),
    });
    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("upstream_unavailable");
  });

  it("only proxies POST /e", async () => {
    const server = await startApp();
    expect((await fetch(`${server.url}/api/hiveit/e`)).status).toBe(404);
    expect((await fetch(`${server.url}/api/hiveit/other`, { method: "POST" })).status).toBe(404);
    expect(upstream.requests).toEqual([]);
  });

  it("validates its options", () => {
    expect(() => hiveitProxy({ target: "", apiKey: "k" })).toThrow(TypeError);
    expect(() => hiveitProxy({ target: "http://x", apiKey: "" })).toThrow(TypeError);
  });
});
