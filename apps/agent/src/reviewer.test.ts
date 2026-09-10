import { describe, expect, it } from "vitest";
import { InMemoryLedger } from "./ledger.ts";
import { silentLogger } from "./log.ts";
import {
  formatReviewComment,
  formatReviewFeedback,
  normalizeVerdict,
  parseVerdict,
  REVIEW_JSON_SCHEMA,
  runReview,
} from "./reviewer.ts";
import {
  FIXED_NOW,
  failedRun,
  makeTicket,
  okRun,
  ScriptedRunner,
  TEST_PROMPTS,
  verdict,
} from "./testing/fakes.ts";
import { parseTicketBody } from "./ticket.ts";

const ticket = makeTicket();
const workspace = { dir: "/w", branch: "agent/t-1", baseRef: "origin/main" };

function input() {
  return {
    ticket,
    parsed: parseTicketBody(ticket.body),
    workspace,
    diff: "diff --git a/x b/x",
    agentsMd: "MANUAL",
    template: TEST_PROMPTS.review,
    round: 1,
    maxTurns: 20,
    budgetUsd: 2,
  };
}

describe("parseVerdict", () => {
  it("accepts a parsed object, bare JSON, and fenced JSON", () => {
    const approve = { verdict: "approve", summary: "ok", findings: [] };
    expect(parseVerdict(approve)).toEqual(approve);
    expect(parseVerdict(`Here you go:\n${JSON.stringify(approve)}`)).toEqual(approve);
    expect(parseVerdict(`\`\`\`json\n${JSON.stringify(approve)}\n\`\`\``)).toEqual(approve);
    expect(parseVerdict("no json here")).toBeNull();
    expect(parseVerdict("{broken")).toBeNull();
    expect(parseVerdict({ verdict: "maybe" })).toBeNull();
  });

  it("enforces the rubric's rule over the verdict field", () => {
    const major = {
      severity: "major",
      area: "tests",
      file: null,
      message: "no assertion",
    } as const;
    const minor = { severity: "minor", area: "scope", file: null, message: "nit" } as const;
    expect(normalizeVerdict({ verdict: "approve", summary: "", findings: [major] }).verdict).toBe(
      "request_changes",
    );
    expect(
      normalizeVerdict({ verdict: "request_changes", summary: "", findings: [minor] }).verdict,
    ).toBe("approve");
    expect(
      normalizeVerdict({ verdict: "request_changes", summary: "", findings: [] }).verdict,
    ).toBe("approve");
  });
});

describe("runReview", () => {
  it("runs read-only with the structured schema and records the spend", async () => {
    const runner = new ScriptedRunner([verdict("approve")]);
    const ledger = new InMemoryLedger();
    const outcome = await runReview(
      { runner, ledger, log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(outcome).toMatchObject({ kind: "verdict", verdict: "approve", costUsd: 0.25, turns: 3 });
    expect(runner.requests[0]).toMatchObject({
      readOnly: true,
      jsonSchema: REVIEW_JSON_SCHEMA,
      maxBudgetUsd: 2,
    });
    expect(runner.requests[0]?.prompt).toContain("REVIEW T-1 round 1\ndiff --git a/x b/x");
    expect(ledger.entries[0]).toMatchObject({ phase: "review", costUsd: 0.25, detail: "round 1" });
  });

  it("falls back to JSON in the message and reports unusable answers", async () => {
    const text = new ScriptedRunner([
      okRun({
        output:
          '{"verdict":"request_changes","summary":"s","findings":[{"severity":"blocking","area":"security","message":"leak"}]}',
      }),
    ]);
    const parsed = await runReview(
      { runner: text, ledger: new InMemoryLedger(), log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(parsed).toMatchObject({ kind: "verdict", verdict: "request_changes" });

    const prose = new ScriptedRunner([okRun({ output: "Looks fine to me." })]);
    const unusable = await runReview(
      { runner: prose, ledger: new InMemoryLedger(), log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(unusable).toMatchObject({
      kind: "error",
      error: "the reviewer did not answer with a valid verdict",
    });

    const crashed = new ScriptedRunner([failedRun("timeout")]);
    const error = await runReview(
      { runner: crashed, ledger: new InMemoryLedger(), log: silentLogger, now: () => FIXED_NOW },
      input(),
    );
    expect(error).toMatchObject({ kind: "error", error: "timeout", costUsd: 0.1 });
  });
});

describe("formatting", () => {
  it("renders a comment and the author's feedback", () => {
    const outcome = {
      kind: "verdict" as const,
      verdict: "request_changes" as const,
      summary: "Needs work.",
      costUsd: 0,
      turns: 0,
      findings: [
        {
          severity: "major" as const,
          area: "tests" as const,
          file: "src/x.test.ts",
          message: "asserts nothing",
        },
        { severity: "minor" as const, area: "scope" as const, file: null, message: "extra rename" },
      ],
    };
    const comment = formatReviewComment(2, outcome);
    expect(comment).toContain("### Independent review, round 2");
    expect(comment).toContain("**Request changes.** Needs work.");
    expect(comment).toContain("- **major** (tests) `src/x.test.ts`: asserts nothing");
    expect(comment).toContain("- **minor** (scope): extra rename");
    expect(formatReviewFeedback(outcome)).toBe(
      "Needs work.\n- **major** (tests) `src/x.test.ts`: asserts nothing\n- **minor** (scope): extra rename",
    );

    const approved = formatReviewComment(1, {
      kind: "verdict",
      verdict: "approve",
      summary: "Fine.",
      findings: [],
      costUsd: 0,
      turns: 0,
    });
    expect(approved).toContain("**Approve.** Fine.\n\nNo findings.");
    const failed = { kind: "error" as const, error: "boom", costUsd: 0, turns: 0 };
    expect(formatReviewComment(1, failed)).toContain("could not produce a verdict: boom");
    expect(formatReviewFeedback(failed)).toBe("");
  });
});
