import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type CostLedger, FileLedger, InMemoryLedger, startOfUtcDay } from "./ledger.ts";

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function fileLedger(): Promise<FileLedger> {
  const dir = await mkdtemp(join(tmpdir(), "hiveit-ledger-"));
  dirs.push(dir);
  return new FileLedger(join(dir, "state", "ledger.jsonl"));
}

function behavesLikeALedger(name: string, make: () => Promise<CostLedger>) {
  describe(name, () => {
    it("sums spend per ticket and since a point in time", async () => {
      const ledger = await make();
      await ledger.record({
        at: "2026-09-10T08:00:00.000Z",
        ticketId: "a",
        phase: "author",
        costUsd: 1,
      });
      await ledger.record({
        at: "2026-09-10T09:00:00.000Z",
        ticketId: "a",
        phase: "review",
        costUsd: 0.5,
      });
      await ledger.record({
        at: "2026-09-09T23:00:00.000Z",
        ticketId: "b",
        phase: "author",
        costUsd: 2,
      });
      await ledger.record({
        at: "2026-09-10T09:30:00.000Z",
        ticketId: "a",
        phase: "outcome",
        costUsd: 0,
        outcome: "in-review",
        url: "https://example/pr/1",
      });
      expect(await ledger.spentForTicket("a")).toBe(1.5);
      expect(await ledger.spentForTicket("b")).toBe(2);
      expect(await ledger.spentSince(new Date("2026-09-10T00:00:00.000Z"))).toBe(1.5);
      expect(await ledger.entriesSince(new Date("2026-09-10T09:00:00.000Z"))).toHaveLength(2);
    });

    it("rejects entries that are not well formed", async () => {
      const ledger = await make();
      await expect(
        ledger.record({ at: "yesterday", ticketId: "a", phase: "author", costUsd: 1 }),
      ).rejects.toThrow();
      await expect(
        ledger.record({
          at: "2026-09-10T08:00:00.000Z",
          ticketId: "a",
          phase: "author",
          costUsd: -1,
        }),
      ).rejects.toThrow();
    });
  });
}

behavesLikeALedger("InMemoryLedger", async () => new InMemoryLedger());
behavesLikeALedger("FileLedger", fileLedger);

describe("FileLedger on disk", () => {
  it("appends JSON lines, creates its directory, and skips lines it cannot read", async () => {
    const ledger = await fileLedger();
    expect(await ledger.spentSince(new Date(0))).toBe(0);
    await ledger.record({
      at: "2026-09-10T08:00:00.000Z",
      ticketId: "a",
      phase: "author",
      costUsd: 1,
    });
    const path = (ledger as unknown as { path: string }).path;
    await writeFile(path, `${await readFile(path, "utf8")}not json\n{"at":"x"}\n`, "utf8");
    expect(await ledger.spentForTicket("a")).toBe(1);
    expect(ledger.skippedLines).toBe(2);
  });
});

describe("startOfUtcDay", () => {
  it("truncates to midnight UTC", () => {
    expect(startOfUtcDay(new Date("2026-09-10T23:59:59.999Z")).toISOString()).toBe(
      "2026-09-10T00:00:00.000Z",
    );
  });
});
