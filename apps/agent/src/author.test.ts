import { describe, expect, it } from "vitest";
import { describeAttempts, runAuthor } from "./author.ts";
import { InMemoryLedger } from "./ledger.ts";
import { silentLogger } from "./log.ts";
import {
  FIXED_NOW,
  failedRun,
  greenGate,
  makeTicket,
  okRun,
  redGate,
  ScriptedGate,
  ScriptedRunner,
  TEST_PROMPTS,
} from "./testing/fakes.ts";
import { parseTicketBody } from "./ticket.ts";

const ticket = makeTicket();
const workspace = { dir: "/w", branch: "agent/t-1", baseRef: "origin/main" };

function input(overrides: Partial<Parameters<typeof runAuthor>[1]> = {}) {
  return {
    ticket,
    parsed: parseTicketBody(ticket.body),
    workspace,
    agentsMd: "MANUAL",
    template: TEST_PROMPTS.author,
    maxAttempts: 3,
    maxTurns: 10,
    costCapUsd: 10,
    reviewFeedback: null,
    ...overrides,
  };
}

describe("runAuthor", () => {
  it("stops at the first green gate and records every run", async () => {
    const runner = new ScriptedRunner([okRun()]);
    const gate = new ScriptedGate([greenGate()]);
    const ledger = new InMemoryLedger();
    const outcome = await runAuthor(
      { runner, gate, ledger, log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(outcome.green).toBe(true);
    expect(outcome.attempts).toHaveLength(1);
    expect(outcome.costUsd).toBe(0.5);
    expect(outcome.report).toBe("Implemented and tested.");
    expect(runner.requests[0]).toMatchObject({
      cwd: "/w",
      maxTurns: 10,
      maxBudgetUsd: 10,
      readOnly: false,
    });
    expect(runner.requests[0]?.prompt).toContain("attempt 1/3 on agent/t-1");
    expect(ledger.entries).toEqual([
      expect.objectContaining({
        ticketId: "ticket-1.md",
        phase: "author",
        costUsd: 0.5,
        turns: 5,
        detail: "attempt 1",
      }),
    ]);
  });

  it("feeds the gate output back into the next attempt", async () => {
    const runner = new ScriptedRunner([okRun(), okRun()]);
    const gate = new ScriptedGate([redGate("FAIL src/format.test.ts > formatBytes"), greenGate()]);
    const outcome = await runAuthor(
      { runner, gate, ledger: new InMemoryLedger(), log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(outcome.green).toBe(true);
    expect(outcome.attempts).toHaveLength(2);
    expect(runner.requests[1]?.prompt).toContain("did not pass the gate");
    expect(runner.requests[1]?.prompt).toContain("FAIL src/format.test.ts > formatBytes");
  });

  it("treats a failed run as a failed attempt and says so next time", async () => {
    const runner = new ScriptedRunner([failedRun("Not logged in"), okRun()]);
    const gate = new ScriptedGate([greenGate()]);
    const outcome = await runAuthor(
      { runner, gate, ledger: new InMemoryLedger(), log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(outcome.green).toBe(true);
    expect(outcome.attempts[0]).toMatchObject({ runError: "Not logged in", gate: null });
    expect(runner.requests[1]?.prompt).toContain(
      "The run itself failed before the gate could run: Not logged in",
    );
    expect(gate.checks).toHaveLength(1);
  });

  it("gives up after the last attempt with a report a person can act on", async () => {
    const runner = new ScriptedRunner([okRun(), okRun({ costUsd: 1 })]);
    const gate = new ScriptedGate([
      redGate("first failure"),
      redGate("second failure", "pnpm gate:blast-radius"),
    ]);
    const outcome = await runAuthor(
      { runner, gate, ledger: new InMemoryLedger(), log: silentLogger, now: () => FIXED_NOW },
      input({ maxAttempts: 2 }),
    );
    expect(outcome.green).toBe(false);
    expect(outcome.costUsd).toBe(1.5);
    expect(outcome.blockedReason).toBe("the gate stayed red after 2 attempt(s)");
    const description = describeAttempts(outcome);
    expect(description).toContain("Attempt 1 ($0.50, 5 turns): gate red at `pnpm check`");
    expect(description).toContain(
      "Attempt 2 ($1.00, 5 turns): gate red at `pnpm gate:blast-radius`",
    );
    expect(description).toContain("second failure");
  });

  it("refuses to start when the ticket's cost cap is spent, and shrinks the budget as it goes", async () => {
    const ledger = new InMemoryLedger();
    await ledger.record({
      at: FIXED_NOW.toISOString(),
      ticketId: ticket.id,
      phase: "author",
      costUsd: 9.98,
    });
    const runner = new ScriptedRunner([]);
    const outcome = await runAuthor(
      { runner, gate: new ScriptedGate([]), ledger, log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(outcome.green).toBe(false);
    expect(outcome.blockedReason).toMatch(/cost cap of \$10.00 per ticket is reached/);
    expect(runner.requests).toHaveLength(0);

    const spending = new InMemoryLedger();
    const budgeted = new ScriptedRunner([okRun({ costUsd: 4 }), okRun({ costUsd: 4 })]);
    await runAuthor(
      {
        runner: budgeted,
        gate: new ScriptedGate([redGate(), greenGate()]),
        ledger: spending,
        log: silentLogger,
        now: () => FIXED_NOW,
      },
      input(),
    );
    expect(budgeted.requests.map((request) => request.maxBudgetUsd)).toEqual([10, 6]);
  });

  it("passes review feedback through on a rework round", async () => {
    const runner = new ScriptedRunner([okRun()]);
    await runAuthor(
      {
        runner,
        gate: new ScriptedGate([greenGate()]),
        ledger: new InMemoryLedger(),
        log: silentLogger,
        now: () => FIXED_NOW,
      },
      input({ reviewFeedback: "- **major** rename it" }),
    );
    expect(runner.requests[0]?.prompt).toContain(
      "An independent reviewer asked for changes:\n\n- **major** rename it",
    );
  });
});
