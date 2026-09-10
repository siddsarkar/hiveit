import { describe, expect, it } from "vitest";
import { postToSlack, renderDigest, summarizeLedger } from "./digest.ts";
import type { LedgerEntry } from "./ledger.ts";

const since = new Date("2026-09-10T00:00:00.000Z");
const until = new Date("2026-09-11T00:00:00.000Z");

const entries: LedgerEntry[] = [
  {
    at: "2026-09-10T08:00:00.000Z",
    ticketId: "a",
    ticketTitle: "Add formatter",
    phase: "author",
    costUsd: 1.2,
    turns: 10,
  },
  {
    at: "2026-09-10T08:30:00.000Z",
    ticketId: "a",
    ticketTitle: "Add formatter",
    phase: "review",
    costUsd: 0.3,
    turns: 3,
  },
  {
    at: "2026-09-10T08:40:00.000Z",
    ticketId: "a",
    ticketTitle: "Add formatter",
    phase: "outcome",
    costUsd: 0,
    outcome: "in-review",
    detail: "pull request opened",
    url: "https://github.com/acme/hiveit/pull/9",
  },
  {
    at: "2026-09-10T09:00:00.000Z",
    ticketId: "b",
    ticketTitle: "Vague one",
    phase: "outcome",
    costUsd: 0,
    outcome: "blocked",
    detail: "The ticket is not ready for the agent:\n- add criteria",
  },
  {
    at: "2026-09-10T10:00:00.000Z",
    ticketId: "c",
    ticketTitle: "Restricted",
    phase: "outcome",
    costUsd: 0,
    outcome: "skipped",
    detail: "tagged for the restricted pipeline",
  },
  {
    at: "2026-09-10T11:00:00.000Z",
    ticketId: "d",
    ticketTitle: "Interrupted",
    phase: "author",
    costUsd: 0.7,
    turns: 4,
  },
  {
    at: "2026-09-09T11:00:00.000Z",
    ticketId: "old",
    ticketTitle: "Yesterday",
    phase: "author",
    costUsd: 5,
  },
];

describe("summarizeLedger", () => {
  it("groups by ticket inside the window, summing runs and taking the last outcome", () => {
    const summary = summarizeLedger(entries, since, until);
    expect(
      summary.tickets.map((ticket) => [
        ticket.ticketId,
        ticket.outcome,
        ticket.costUsd,
        ticket.runs,
      ]),
    ).toEqual([
      ["a", "in-review", 1.5, 2],
      ["d", null, 0.7, 1],
      ["c", "skipped", 0, 0],
      ["b", "blocked", 0, 0],
    ]);
    expect(summary.tickets[0]?.url).toBe("https://github.com/acme/hiveit/pull/9");
    expect(summary.totalCostUsd).toBeCloseTo(2.2);
  });
});

describe("renderDigest", () => {
  it("writes the sections a person wants to skim", () => {
    const text = renderDigest(summarizeLedger(entries, since, until));
    expect(text).toContain("# hiveit agent digest, 2026-09-10T00:00 to 2026-09-11T00:00 UTC");
    expect(text).toContain("## Pull requests waiting for a person (1)");
    expect(text).toContain(
      "- **Add formatter** ($1.50, 2 runs) https://github.com/acme/hiveit/pull/9",
    );
    expect(text).toContain("## Blocked (1)");
    expect(text).toContain("- **Vague one**\n  The ticket is not ready for the agent:");
    expect(text).toContain("## Skipped (1)");
    expect(text).toContain("## Still running or interrupted (1)");
    expect(text).toContain("Total spend: $2.20.");
  });

  it("says so when nothing happened", () => {
    expect(renderDigest(summarizeLedger([], since, until))).toContain("Nothing happened");
  });
});

describe("postToSlack", () => {
  it("posts the text and fails on a bad status", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetchFn: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: String(init?.body) });
      return new Response("ok", { status: calls.length === 1 ? 200 : 500 });
    };
    await postToSlack("https://hooks.slack.com/x", "hello", fetchFn);
    expect(calls[0]).toEqual({ url: "https://hooks.slack.com/x", body: '{"text":"hello"}' });
    await expect(postToSlack("https://hooks.slack.com/x", "again", fetchFn)).rejects.toThrow(/500/);
  });
});
