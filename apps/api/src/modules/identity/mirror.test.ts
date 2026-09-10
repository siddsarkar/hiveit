import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type IdentityMirrorMetrics, IdentityMirrorSync, type MappingSink } from "./mirror.ts";
import { compareCursor, InMemoryIdentityStore } from "./model.ts";
import type { DistinctIdMapping, MappingCursor } from "./types.ts";

const PROJECT = "11111111-1111-4111-8111-111111111111";

class RecordingSink implements MappingSink {
  readonly batches: DistinctIdMapping[][] = [];
  failNext = false;

  async upsertMappings(rows: readonly DistinctIdMapping[]): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("clickhouse down");
    }
    this.batches.push([...rows]);
  }
}

class CountingMetrics implements IdentityMirrorMetrics {
  copied = 0;
  failures = 0;

  mirrorCopied(count: number): void {
    this.copied += count;
  }

  mirrorFailed(): void {
    this.failures += 1;
  }
}

const silentLogger = { info() {}, error() {} };

function setup(options: { batchSize?: number; overlapMs?: number } = {}) {
  let tick = 0;
  const store = new InMemoryIdentityStore({
    now: () => {
      tick += 1000;
      return new Date(tick);
    },
  });
  const sink = new RecordingSink();
  const metrics = new CountingMetrics();
  const mirror = new IdentityMirrorSync(
    store,
    sink,
    { pollIntervalMs: 100, overlapMs: options.overlapMs ?? 0, batchSize: options.batchSize ?? 2 },
    silentLogger,
    metrics,
  );
  const identify = (distinctId: string, anonymousDistinctId: string | null) =>
    store.identify({ projectId: PROJECT, distinctId, anonymousDistinctId, setProperties: {} });
  return { store, sink, metrics, mirror, identify };
}

describe("IdentityMirrorSync", () => {
  it("copies everything on the first pass in batches, then only new changes", async () => {
    const { store, sink, metrics, mirror, identify } = setup({ batchSize: 2 });
    await identify("u1", "a1");
    await store.alias({ projectId: PROJECT, distinctId: "u1", alias: "x1" });

    expect(await mirror.syncOnce()).toBe(3);
    expect(sink.batches.map((batch) => batch.map((row) => row.distinctId))).toEqual([
      ["u1", "a1"],
      ["x1"],
    ]);
    expect(metrics.copied).toBe(3);

    expect(await mirror.syncOnce()).toBe(0);

    await identify("u2", null);
    expect(await mirror.syncOnce()).toBe(1);
    expect(sink.batches.at(-1)?.map((row) => row.distinctId)).toEqual(["u2"]);
  });

  it("re-reads the overlap window so late commits are not missed", async () => {
    const { sink, mirror, identify } = setup({ batchSize: 10, overlapMs: 5000 });
    await identify("u1", null);
    await mirror.syncOnce();
    expect(await mirror.syncOnce()).toBe(1);
    expect(sink.batches).toHaveLength(2);
  });

  it("re-emits ids moved by a merge with a higher version pointing at the surviving person", async () => {
    const { store, sink, mirror, identify } = setup({ batchSize: 10 });
    await identify("u1", null);
    await store.alias({ projectId: PROJECT, distinctId: "a1", alias: "a2" });
    await mirror.syncOnce();
    const versionsBefore = new Map(sink.batches.flat().map((row) => [row.distinctId, row.version]));

    await identify("u1", "a1");
    expect(await mirror.syncOnce()).toBe(2);

    const moved = sink.batches.at(-1) ?? [];
    expect(moved.map((row) => row.distinctId).sort()).toEqual(["a1", "a2"]);
    for (const row of moved) {
      expect(row.personId).toBe(store.personIdOf(PROJECT, "u1"));
      expect(row.version).toBeGreaterThan(
        versionsBefore.get(row.distinctId) ?? Number.POSITIVE_INFINITY,
      );
    }
  });

  it("does not advance the cursor when the sink fails", async () => {
    const { sink, metrics, mirror, identify } = setup({ batchSize: 10 });
    await identify("u1", null);
    sink.failNext = true;
    await expect(mirror.syncOnce()).rejects.toThrow("clickhouse down");
    expect(await mirror.syncOnce()).toBe(1);
    expect(metrics.copied).toBe(1);
  });

  describe("background loop", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("polls on the interval, survives failures and stops cleanly", async () => {
      const { sink, metrics, mirror, identify } = setup({ batchSize: 10 });
      await identify("u1", null);
      sink.failNext = true;
      mirror.start();
      mirror.start();
      await vi.advanceTimersByTimeAsync(100);
      expect(metrics.failures).toBe(1);
      expect(sink.batches).toEqual([]);
      await vi.advanceTimersByTimeAsync(100);
      expect(sink.batches).toHaveLength(1);
      await mirror.stop();
      await identify("u2", null);
      await vi.advanceTimersByTimeAsync(500);
      expect(sink.batches).toHaveLength(1);
    });
  });
});

describe("IdentityMirrorSync without metrics", () => {
  it("works with the default no-op metrics", async () => {
    const store = new InMemoryIdentityStore();
    const sink = new RecordingSink();
    const mirror = new IdentityMirrorSync(
      store,
      sink,
      { pollIntervalMs: 100, overlapMs: 0, batchSize: 10 },
      silentLogger,
    );
    await store.identify({
      projectId: PROJECT,
      distinctId: "u1",
      anonymousDistinctId: null,
      setProperties: {},
    });
    expect(await mirror.syncOnce()).toBe(1);
    sink.failNext = true;
    mirror.start();
    await new Promise((resolve) => setTimeout(resolve, 150));
    await mirror.stop();
  });

  it("stop waits for a pass that is in flight", async () => {
    const store = new InMemoryIdentityStore();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sink: MappingSink = {
      async upsertMappings() {
        await gate;
      },
    };
    const mirror = new IdentityMirrorSync(
      store,
      sink,
      { pollIntervalMs: 20, overlapMs: 0, batchSize: 10 },
      silentLogger,
    );
    await store.identify({
      projectId: PROJECT,
      distinctId: "u1",
      anonymousDistinctId: null,
      setProperties: {},
    });
    mirror.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    let stopped = false;
    const stopping = mirror.stop().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped).toBe(false);
    release();
    await stopping;
    expect(stopped).toBe(true);
  });
});

describe("compareCursor", () => {
  it("orders by time, then version", () => {
    const a: MappingCursor = { updatedAt: new Date(1000), version: 5 };
    const b: MappingCursor = { updatedAt: new Date(1000), version: 6 };
    const c: MappingCursor = { updatedAt: new Date(2000), version: 1 };
    expect(compareCursor(a, b)).toBeLessThan(0);
    expect(compareCursor(b, c)).toBeLessThan(0);
    expect(compareCursor(c, a)).toBeGreaterThan(0);
    expect(compareCursor(a, a)).toBe(0);
  });
});
