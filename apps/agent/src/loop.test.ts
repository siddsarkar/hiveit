import { describe, expect, it } from "vitest";
import type { GateResult } from "./gate.ts";
import { InMemoryLedger } from "./ledger.ts";
import { recordingLogger } from "./log.ts";
import { type LoopDeps, pullRequestBody, tick } from "./loop.ts";
import type { RunResult } from "./runner.ts";
import {
  FakeWorkspaces,
  FIXED_NOW,
  failedRun,
  greenGate,
  InMemoryTicketSource,
  makeTicket,
  okRun,
  RecordingPullRequests,
  redGate,
  ScriptedGate,
  ScriptedRunner,
  TEST_PROMPTS,
  testConfig,
  verdict,
} from "./testing/fakes.ts";
import { parseTicketBody } from "./ticket.ts";

interface Scenario {
  readonly tickets?: Parameters<typeof makeTicket>[0][];
  readonly runs?: RunResult[];
  readonly gates?: GateResult[];
  readonly env?: Record<string, string>;
  readonly ledger?: InMemoryLedger;
}

function scenario(options: Scenario = {}) {
  const tickets = new InMemoryTicketSource((options.tickets ?? [{}]).map(makeTicket));
  const workspaces = new FakeWorkspaces();
  const runner = new ScriptedRunner(options.runs ?? [okRun(), verdict("approve")]);
  const gate = new ScriptedGate(options.gates ?? [greenGate()]);
  const pullRequests = new RecordingPullRequests();
  const ledger = options.ledger ?? new InMemoryLedger();
  const log = recordingLogger();
  const deps: LoopDeps = {
    config: testConfig(options.env),
    tickets,
    workspaces,
    runner,
    gate,
    pullRequests,
    ledger,
    prompts: TEST_PROMPTS,
    agentsMd: "MANUAL",
    log,
    now: () => FIXED_NOW,
  };
  return { deps, tickets, workspaces, runner, gate, pullRequests, ledger, log };
}

describe("tick", () => {
  it("does nothing while paused", async () => {
    const s = scenario({ env: { HIVEIT_AGENT_PAUSED: "true" } });
    const result = await tick(s.deps);
    expect(result).toEqual({ paused: true, dailyCapReached: false, outcomes: [] });
    expect(s.tickets.listCalls).toBe(0);
    expect(s.log.lines[0]?.message).toContain("paused");
  });

  it("does nothing once the daily cap is spent", async () => {
    const ledger = new InMemoryLedger();
    await ledger.record({
      at: FIXED_NOW.toISOString(),
      ticketId: "earlier",
      phase: "author",
      costUsd: 50,
    });
    const s = scenario({ ledger });
    const result = await tick(s.deps);
    expect(result.dailyCapReached).toBe(true);
    expect(s.tickets.listCalls).toBe(0);
  });

  it("takes tickets in priority order, up to the per-tick limit", async () => {
    const s = scenario({
      tickets: [
        { key: "LOW", priority: 5, id: "low.md" },
        { key: "HIGH", priority: 0, id: "high.md" },
      ],
      runs: [okRun(), verdict("approve")],
    });
    const result = await tick(s.deps);
    expect(result.outcomes.map((outcome) => outcome.ticket.key)).toEqual(["HIGH"]);
    expect(s.tickets.statusOf("LOW")).toBeNull();
  });

  it("runs the whole pipeline to an approved pull request", async () => {
    const s = scenario();
    const result = await tick(s.deps);

    expect(result.outcomes[0]).toMatchObject({
      outcome: "in-review",
      pullRequest: { number: 1, url: "https://github.com/acme/hiveit/pull/1" },
      costUsd: 0.75,
    });
    expect(s.tickets.transitions.map((t) => t.status)).toEqual(["In progress", "In review"]);
    expect(s.tickets.transitions[1]?.note).toContain("https://github.com/acme/hiveit/pull/1");
    expect(s.workspaces.created[0]?.branch).toBe("agent/t-1-add-a-byte-formatter");
    expect(s.workspaces.commits).toEqual(["T-1: Add a byte formatter"]);
    expect(s.workspaces.pushed).toHaveLength(1);
    expect(s.workspaces.removed).toHaveLength(1);
    expect(s.pullRequests.opened[0]).toMatchObject({
      branch: "agent/t-1-add-a-byte-formatter",
      base: "main",
      title: "T-1: Add a byte formatter",
      labels: ["agent"],
    });
    expect(s.pullRequests.opened[0]?.body).toContain("- [ ] `formatBytes(1536)`");
    expect(s.pullRequests.opened[0]?.body).toContain("Implemented and tested.");
    expect(s.pullRequests.comments[0]?.body).toContain("**Approve.**");
    // The reviewer saw the diff and ran read-only.
    expect(s.runner.requests[1]).toMatchObject({ readOnly: true });
    expect(s.runner.requests[1]?.prompt).toContain("diff --git a/x b/x");
    expect(s.ledger.entries.map((entry) => entry.phase)).toEqual(["author", "review", "outcome"]);
    expect(s.ledger.entries[2]).toMatchObject({
      outcome: "in-review",
      url: "https://github.com/acme/hiveit/pull/1",
    });
  });

  it("never pushes or opens anything real in local mode", async () => {
    const s = scenario({ env: { HIVEIT_AGENT_MODE: "local" } });
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("in-review");
    expect(s.workspaces.pushed).toEqual([]);
    expect(s.workspaces.commits).toHaveLength(1);
    expect(s.log.lines.some((line) => line.message === "local mode: would push")).toBe(true);
  });

  it("blocks a vague ticket without starting a run", async () => {
    const s = scenario({ tickets: [{ body: "no criteria" }] });
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("blocked");
    expect(s.tickets.transitions).toEqual([
      expect.objectContaining({
        status: "Blocked",
        note: expect.stringContaining("Acceptance criteria"),
      }),
    ]);
    expect(s.workspaces.created).toEqual([]);
    expect(s.runner.requests).toEqual([]);
  });

  it("skips restricted tickets and leaves them Ready", async () => {
    const s = scenario({ tickets: [{ tags: ["pipeline:restricted"] }] });
    const result = await tick(s.deps);
    expect(result.outcomes[0]).toMatchObject({
      outcome: "skipped",
      reason: "tagged for the restricted pipeline",
    });
    expect(s.tickets.transitions).toEqual([]);
  });

  it("blocks with what it tried when the gate never goes green", async () => {
    const s = scenario({
      runs: [okRun(), failedRun("crashed"), okRun()],
      gates: [redGate("FAIL one"), redGate("FAIL three")],
    });
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("blocked");
    const note = s.tickets.transitions.at(-1)?.note ?? "";
    expect(note).toContain("gate stayed red after 3 attempt(s)");
    expect(note).toContain("Attempt 2");
    expect(note).toContain("the run failed: crashed");
    expect(note).toContain("FAIL three");
    expect(s.pullRequests.opened).toEqual([]);
    expect(s.workspaces.pushed).toEqual([]);
    expect(s.workspaces.removed).toHaveLength(1);
  });

  it("blocks when the gate passes but nothing changed", async () => {
    const s = scenario();
    s.workspaces.changes = false;
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("blocked");
    expect(result.outcomes[0]?.reason).toContain("changed nothing");
    expect(s.pullRequests.opened).toEqual([]);
  });

  it("reworks after a request-changes review and lands on approval", async () => {
    const s = scenario({
      runs: [
        okRun(),
        verdict("request_changes", [{ severity: "major", message: "rename it" }]),
        okRun({ output: "renamed" }),
        verdict("approve"),
      ],
      gates: [greenGate(), greenGate()],
    });
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("in-review");
    expect(s.workspaces.commits).toEqual([
      "T-1: Add a byte formatter",
      "T-1: address review round 1",
    ]);
    expect(s.workspaces.pushed).toHaveLength(2);
    expect(s.pullRequests.comments.map((c) => c.body.split("\n")[0])).toEqual([
      "### Independent review, round 1",
      "### Independent review, round 2",
    ]);
    expect(s.runner.requests[2]?.prompt).toContain("An independent reviewer asked for changes:");
    expect(s.runner.requests[2]?.prompt).toContain("rename it");
    expect(result.outcomes[0]?.costUsd).toBeCloseTo(1.5);
  });

  it("blocks with the PR left open when the reviewer is still unhappy after two rounds", async () => {
    const s = scenario({
      runs: [
        okRun(),
        verdict("request_changes", [{ severity: "blocking", message: "a" }]),
        okRun(),
        verdict("request_changes", [{ severity: "major", message: "b" }]),
      ],
      gates: [greenGate(), greenGate()],
    });
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("blocked");
    expect(result.outcomes[0]?.reason).toContain("after 2 round(s)");
    expect(result.outcomes[0]?.pullRequest?.url).toBe("https://github.com/acme/hiveit/pull/1");
    expect(s.tickets.statusOf("T-1")).toBe("Blocked");
    expect(s.pullRequests.comments).toHaveLength(2);
  });

  it("blocks when the rework fails the gate, or the reviewer cannot answer", async () => {
    const rework = scenario({
      runs: [
        okRun(),
        verdict("request_changes", [{ severity: "major", message: "x" }]),
        okRun(),
        okRun(),
        okRun(),
      ],
      gates: [greenGate(), redGate(), redGate(), redGate()],
    });
    const reworked = await tick(rework.deps);
    expect(reworked.outcomes[0]?.reason).toContain(
      "Rework after review round 1 did not pass the gate",
    );

    const broken = scenario({ runs: [okRun(), okRun({ output: "I approve, I guess" })] });
    const result = await tick(broken.deps);
    expect(result.outcomes[0]?.outcome).toBe("blocked");
    expect(result.outcomes[0]?.reason).toContain("could not produce a verdict");
    expect(broken.pullRequests.comments[0]?.body).toContain("could not produce a verdict");
  });

  it("skips review entirely when no rounds are configured", async () => {
    const s = scenario({ env: { HIVEIT_AGENT_MAX_REVIEW_ROUNDS: "0" }, runs: [okRun()] });
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("in-review");
    expect(s.pullRequests.comments).toEqual([]);
  });

  it("blocks and cleans up when the pipeline itself throws", async () => {
    const s = scenario();
    s.workspaces.createError = new Error("git fetch failed");
    const result = await tick(s.deps);
    expect(result.outcomes[0]?.outcome).toBe("blocked");
    expect(result.outcomes[0]?.reason).toBe("The pipeline failed: git fetch failed");
    expect(s.tickets.statusOf("T-1")).toBe("Blocked");
    expect(s.workspaces.removed).toEqual([]);
    expect(s.log.lines.some((line) => line.level === "error")).toBe(true);
  });

  it("stops picking up tickets once a tick crosses the daily cap", async () => {
    const s = scenario({
      tickets: [
        { key: "A", id: "a.md", priority: 0 },
        { key: "B", id: "b.md", priority: 1 },
      ],
      env: { HIVEIT_AGENT_MAX_TICKETS_PER_TICK: "2", HIVEIT_AGENT_COST_CAP_DAY_USD: "0.6" },
      runs: [okRun({ costUsd: 0.5 }), verdict("approve")],
    });
    const result = await tick(s.deps);
    expect(result.outcomes.map((o) => o.ticket.key)).toEqual(["A"]);
    expect(result.dailyCapReached).toBe(true);
  });
});

describe("pullRequestBody", () => {
  it("links the ticket, lists the criteria as checkboxes, and says it will not merge", () => {
    const ticket = makeTicket({ url: "https://notion.so/T-1" });
    const body = pullRequestBody(ticket, parseTicketBody(ticket.body), {
      green: true,
      attempts: [],
      costUsd: 1.234,
      report: "  Did the thing.  ",
      blockedReason: null,
    });
    expect(body).toContain("Closes [T-1](https://notion.so/T-1).");
    expect(body).toContain("- [ ] `formatBytes(0)`");
    expect(body).toContain("Did the thing.");
    expect(body).toContain("$1.23");
    expect(body).toContain("It does not merge; a person does");
    expect(
      pullRequestBody(makeTicket(), parseTicketBody(""), {
        green: true,
        attempts: [],
        costUsd: 0,
        report: "",
        blockedReason: null,
      }),
    ).toContain("(no report)");
  });
});
