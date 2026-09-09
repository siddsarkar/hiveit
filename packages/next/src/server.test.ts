import type { SendOutcome, Transport, WireBatch } from "@hiveit/core";
import { afterEach, describe, expect, it } from "vitest";
import { createClient, getSharedClient, resetSharedClient } from "./server.ts";
import { VERSION } from "./version.ts";

class RecordingTransport implements Transport {
  readonly batches: WireBatch[] = [];

  async send(batch: WireBatch): Promise<SendOutcome> {
    this.batches.push(batch);
    return { kind: "ok" };
  }
}

const options = { endpoint: "http://hiveit:3000/e", apiKey: "hvw_key" };

afterEach(async () => {
  await resetSharedClient();
});

describe("createClient", () => {
  it("reports this adapter as the sdk", async () => {
    const transport = new RecordingTransport();
    const client = createClient({ ...options, transport });
    client.capture({ event: "order_placed", distinctId: "user-42" });
    await client.flush();

    expect(transport.batches[0]?.sdk).toEqual({ name: "@hiveit/next", version: VERSION });
    expect(transport.batches[0]?.events[0]).toMatchObject({
      event: "order_placed",
      distinct_id: "user-42",
    });
    await client.shutdown();
  });
});

describe("getSharedClient", () => {
  it("returns the same client until it is reset", async () => {
    const first = getSharedClient({ ...options, transport: new RecordingTransport() });
    expect(getSharedClient({ ...options, transport: new RecordingTransport() })).toBe(first);

    await resetSharedClient();
    expect(getSharedClient({ ...options, transport: new RecordingTransport() })).not.toBe(first);
  });

  it("resetting without a client is a no-op", async () => {
    await resetSharedClient();
    await expect(resetSharedClient()).resolves.toBeUndefined();
  });
});
