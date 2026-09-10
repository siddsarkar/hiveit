import type { Gate, GateResult } from "./gate.ts";
import type { CostLedger } from "./ledger.ts";
import type { Logger } from "./log.ts";
import { buildAuthorPrompt, tail } from "./prompts.ts";
import type { AgentRunner } from "./runner.ts";
import type { ParsedTicketBody, Ticket } from "./ticket.ts";
import type { Workspace } from "./workspace.ts";

/**
 * The author is a model run followed by the gate, repeated until the gate
 * is green or the attempts or the money run out. The model never decides
 * whether it is done; the gate does.
 */

export interface AuthorAttempt {
  readonly attempt: number;
  readonly costUsd: number;
  readonly turns: number;
  /** The run failed before the gate could be tried. */
  readonly runError: string | null;
  readonly gate: GateResult | null;
  /** The model's final message, which becomes the PR description when the gate is green. */
  readonly report: string;
}

export interface AuthorOutcome {
  readonly green: boolean;
  readonly attempts: readonly AuthorAttempt[];
  readonly costUsd: number;
  readonly report: string;
  /** Why it stopped without a green gate. */
  readonly blockedReason: string | null;
}

export interface AuthorDeps {
  readonly runner: AgentRunner;
  readonly gate: Gate;
  readonly ledger: CostLedger;
  readonly log: Logger;
  readonly now: () => Date;
}

export interface AuthorInput {
  readonly ticket: Ticket;
  readonly parsed: ParsedTicketBody;
  readonly workspace: Workspace;
  readonly agentsMd: string;
  readonly template: string;
  readonly maxAttempts: number;
  readonly maxTurns: number;
  readonly costCapUsd: number;
  readonly reviewFeedback: string | null;
}

/** Below this there is no point starting a run; the CLI would stop it at once. */
const MIN_USEFUL_BUDGET_USD = 0.05;

export async function runAuthor(deps: AuthorDeps, input: AuthorInput): Promise<AuthorOutcome> {
  const attempts: AuthorAttempt[] = [];
  let previousFailure: string | null = null;
  let costUsd = 0;
  let blockedReason: string | null = null;

  for (let attempt = 1; attempt <= input.maxAttempts; attempt += 1) {
    const spent = await deps.ledger.spentForTicket(input.ticket.id);
    const remaining = input.costCapUsd - spent;
    if (remaining < MIN_USEFUL_BUDGET_USD) {
      blockedReason = `the cost cap of $${input.costCapUsd.toFixed(2)} per ticket is reached ($${spent.toFixed(2)} spent)`;
      break;
    }

    deps.log.info("author attempt", { ticket: input.ticket.key, attempt, budgetUsd: remaining });
    const prompt = buildAuthorPrompt(input.template, {
      ticket: input.ticket,
      parsed: input.parsed,
      branch: input.workspace.branch,
      agentsMd: input.agentsMd,
      attempt,
      maxAttempts: input.maxAttempts,
      previousFailure,
      reviewFeedback: input.reviewFeedback,
    });
    const result = await deps.runner.run({
      cwd: input.workspace.dir,
      prompt,
      maxTurns: input.maxTurns,
      maxBudgetUsd: remaining,
      readOnly: false,
    });
    costUsd += result.costUsd;
    await deps.ledger.record({
      at: deps.now().toISOString(),
      ticketId: input.ticket.id,
      ticketTitle: input.ticket.title,
      phase: "author",
      costUsd: result.costUsd,
      turns: result.turns,
      detail: result.error === null ? `attempt ${attempt}` : `attempt ${attempt}: ${result.error}`,
    });

    if (!result.ok) {
      attempts.push({
        attempt,
        costUsd: result.costUsd,
        turns: result.turns,
        runError: result.error,
        gate: null,
        report: result.output,
      });
      previousFailure = `The run itself failed before the gate could run: ${result.error ?? "unknown error"}`;
      continue;
    }

    const gate = await deps.gate.check(input.workspace);
    attempts.push({
      attempt,
      costUsd: result.costUsd,
      turns: result.turns,
      runError: null,
      gate,
      report: result.output,
    });
    deps.log.info("gate result", {
      ticket: input.ticket.key,
      attempt,
      green: gate.green,
      failedCommand: gate.failedCommand,
      durationMs: gate.durationMs,
    });
    if (gate.green) {
      return { green: true, attempts, costUsd, report: result.output, blockedReason: null };
    }
    previousFailure = tail(gate.output);
  }

  const last = attempts.at(-1);
  return {
    green: false,
    attempts,
    costUsd,
    report: last?.report ?? "",
    blockedReason: blockedReason ?? `the gate stayed red after ${attempts.length} attempt(s)`,
  };
}

/** What a person reads on the Blocked ticket: each attempt and where it stopped. */
export function describeAttempts(outcome: AuthorOutcome): string {
  const lines = outcome.attempts.map((attempt) => {
    const spend = `$${attempt.costUsd.toFixed(2)}, ${attempt.turns} turns`;
    if (attempt.runError !== null) {
      return `Attempt ${attempt.attempt} (${spend}): the run failed: ${attempt.runError}`;
    }
    if (attempt.gate?.green === true) {
      return `Attempt ${attempt.attempt} (${spend}): gate green`;
    }
    const failed = attempt.gate?.failedCommand ?? "unknown command";
    const excerpt = tail(attempt.gate?.output ?? "", 800).trim();
    return `Attempt ${attempt.attempt} (${spend}): gate red at \`${failed}\`\n${excerpt}`;
  });
  return [outcome.blockedReason ?? "", ...lines].filter((line) => line.length > 0).join("\n\n");
}
