import {
  HiveitClient,
  type HiveitError,
  type SendOutcome,
  type Transport,
  type WireBatch,
} from "@hiveit/core";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createClient, hiveit } from "./middleware.ts";
import { type RunningServer, startExpress } from "./test-support.ts";
import { VERSION } from "./version.ts";

class RecordingTransport implements Transport {
  readonly batches: WireBatch[] = [];

  async send(batch: WireBatch): Promise<SendOutcome> {
    this.batches.push(batch);
    return { kind: "ok" };
  }
}

const servers: RunningServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe("hiveit middleware", () => {
  it("binds req.hiveit to the resolved distinct id", async () => {
    const transport = new RecordingTransport();
    const client = new HiveitClient({
      endpoint: "/e",
      transport,
      flushAt: 100,
      flushIntervalMs: 60_000,
    });
    const app = express();
    app.use(hiveit({ client, distinctId: (req) => req.header("x-user") }));
    app.post("/orders", (req, res) => {
      req.hiveit.track("order_placed", { total: 42 });
      res.json({ distinctId: req.hiveit.distinctId });
    });
    const server = await startExpress(app);
    servers.push(server);

    const response = await fetch(`${server.url}/orders`, {
      method: "POST",
      headers: { "x-user": "user-7" },
    });
    expect(await response.json()).toEqual({ distinctId: "user-7" });

    await client.flush();
    expect(transport.batches[0]?.events).toEqual([
      expect.objectContaining({
        event: "order_placed",
        distinct_id: "user-7",
        properties: { total: 42 },
      }),
    ]);
  });

  it("works without a resolver and reports a throwing one", async () => {
    const errors: HiveitError[] = [];
    const client = new HiveitClient({
      endpoint: "/e",
      transport: new RecordingTransport(),
      onError: (error) => errors.push(error),
    });
    const app = express();
    app.get("/plain", hiveit({ client }), (req, res) => {
      res.json({ distinctId: req.hiveit.distinctId ?? null });
    });
    app.get(
      "/broken",
      hiveit({
        client,
        distinctId: () => {
          throw new Error("cookie parser missing");
        },
      }),
      (req, res) => {
        res.json({ distinctId: req.hiveit.distinctId ?? null });
      },
    );
    const server = await startExpress(app);
    servers.push(server);

    expect(await (await fetch(`${server.url}/plain`)).json()).toEqual({ distinctId: null });
    expect(await (await fetch(`${server.url}/broken`)).json()).toEqual({ distinctId: null });
    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("invalid_argument");
    await client.shutdown();
  });
});

describe("createClient", () => {
  it("reports this adapter as the sdk", async () => {
    const transport = new RecordingTransport();
    const client = createClient({ endpoint: "/e", transport });
    client.capture({ event: "e", distinctId: "u" });
    await client.flush();
    expect(transport.batches[0]?.sdk).toEqual({ name: "@hiveit/express", version: VERSION });
  });
});
