import { type AuthorOutcome, describeAttempts, runAuthor } from "./author.ts";
import type { AgentConfig } from "./config.ts";
import type { Gate } from "./gate.ts";
import { type CostLedger, startOfUtcDay, type TicketOutcomeKind } from "./ledger.ts";
import type { Logger } from "./log.ts";
import type { PromptTemplates } from "./prompts.ts";
import type { OpenedPullRequest, PullRequests } from "./pull-requests.ts";
import { formatReviewComment, formatReviewFeedback, runReview } from "./reviewer.ts";
import type { AgentRunner } from "./runner.ts";
import {
  branchNameFor,
  type ParsedTicketBody,
  parseTicketBody,
  sortByPriority,
  type Ticket,
  validateTicket,
} from "./ticket.ts";
import type { TicketSource } from "./tickets/source.ts";
import type { Workspace, WorkspaceManager } from "./workspace.ts";

/**
 * One tick: take the Ready tickets in priority order and, for each, run the
 * pipeline to a pull request or a Blocked ticket with an explanation. The
 * loop never merges; that is what dry-run means, and it stays that way
 * until a person flips it after watching the PRs for a while.
 */

export interface LoopDeps {
  readonly config: AgentConfig;
  readonly tickets: TicketSource;
  readonly workspaces: WorkspaceManager;
  readonly runner: AgentRunner;
  readonly gate: Gate;
  readonly pullRequests: PullRequests;
  readonly ledger: CostLedger;
  readonly prompts: PromptTemplates;
  readonly agentsMd: string;
  readonly log: Logger;
  readonly now: () => Date;
}

export interface TicketOutcome {
  readonly ticket: Ticket;
  readonly outcome: TicketOutcomeKind;
  readonly reason: string;
  readonly pullRequest: OpenedPullRequest | null;
  readonly costUsd: number;
}

export interface TickResult {
  readonly paused: boolean;
  readonly dailyCapReached: boolean;
  readonly outcomes: readonly TicketOutcome[];
}

export const AGENT_PR_LABEL = "agent";

export async function tick(deps: LoopDeps): Promise<TickResult> {
  const { config, log } = deps;
  if (config.paused) {
    log.warn("the agent is paused (HIVEIT_AGENT_PAUSED); nothing will run");
    return { paused: true, dailyCapReached: false, outcomes: [] };
  }
  const outcomes: TicketOutcome[] = [];
  if (await dailyCapReached(deps)) {
    return { paused: false, dailyCapReached: true, outcomes };
  }

  const ready = sortByPriority(await deps.tickets.listReady());
  log.info("tick", {
    mode: config.mode,
    ready: ready.length,
    limit: config.limits.maxTicketsPerTick,
  });
  for (const ticket of ready.slice(0, config.limits.maxTicketsPerTick)) {
    if (outcomes.length > 0 && (await dailyCapReached(deps))) {
      return { paused: false, dailyCapReached: true, outcomes };
    }
    outcomes.push(await processTicket(deps, ticket));
  }
  return { paused: false, dailyCapReached: false, outcomes };
}

async function dailyCapReached(deps: LoopDeps): Promise<boolean> {
  const spent = await deps.ledger.spentSince(startOfUtcDay(deps.now()));
  const cap = deps.config.limits.costCapDayUsd;
  if (spent >= cap) {
    deps.log.warn("the daily cost cap is reached; no more tickets today", {
      spentUsd: spent,
      capUsd: cap,
    });
    return true;
  }
  return false;
}

async function processTicket(deps: LoopDeps, ticket: Ticket): Promise<TicketOutcome> {
  const problems = validateTicket(ticket);
  if (problems.some((problem) => problem.code === "restricted")) {
    // Not ours: leave it Ready for the restricted pipeline and say nothing.
    return finish(deps, ticket, "skipped", "tagged for the restricted pipeline", null, 0);
  }
  if (problems.length > 0) {
    const reason = `The ticket is not ready for the agent:\n${problems.map((p) => `- ${p.message}`).join("\n")}`;
    await deps.tickets.transition(ticket, "Blocked", reason);
    return finish(deps, ticket, "blocked", reason, null, 0);
  }

  const parsed = parseTicketBody(ticket.body);
  const branch = branchNameFor(ticket);
  await deps.tickets.transition(
    ticket,
    "In progress",
    `The agent started work on branch ${branch}.`,
  );

  let workspace: Workspace | null = null;
  let pullRequest: OpenedPullRequest | null = null;
  let costUsd = 0;
  try {
    workspace = await deps.workspaces.create(branch);

    const author = await runAuthorRound(deps, ticket, parsed, workspace, null);
    costUsd += author.costUsd;
    if (!author.green) {
      return await block(deps, ticket, describeAttempts(author), null, costUsd);
    }
    if (!(await deps.workspaces.hasChanges(workspace))) {
      return await block(
        deps,
        ticket,
        "The gate passed but the run changed nothing; the ticket may already be done or may be too vague.",
        null,
        costUsd,
      );
    }
    await deps.workspaces.commitAll(workspace, `${ticket.key}: ${ticket.title}`);
    await publish(deps, workspace);

    pullRequest = await deps.pullRequests.open({
      branch,
      base: deps.config.repo.baseBranch,
      title: `${ticket.key}: ${ticket.title}`,
      body: pullRequestBody(ticket, parsed, author),
      labels: [AGENT_PR_LABEL],
    });
    deps.log.info("pull request opened", { ticket: ticket.key, url: pullRequest.url });

    let approved = deps.config.limits.maxReviewRounds === 0;
    for (let round = 1; round <= deps.config.limits.maxReviewRounds; round += 1) {
      const review = await runReview(
        { runner: deps.runner, ledger: deps.ledger, log: deps.log, now: deps.now },
        {
          ticket,
          parsed,
          workspace,
          diff: await deps.workspaces.diff(workspace),
          agentsMd: deps.agentsMd,
          template: deps.prompts.review,
          round,
          maxTurns: deps.config.runner.maxTurns,
          budgetUsd: await remainingBudget(deps, ticket),
        },
      );
      costUsd += review.costUsd;
      await deps.pullRequests.comment(pullRequest.number, formatReviewComment(round, review));
      if (review.kind === "error") {
        return await block(
          deps,
          ticket,
          `The independent reviewer could not produce a verdict: ${review.error}`,
          pullRequest,
          costUsd,
        );
      }
      if (review.verdict === "approve") {
        approved = true;
        break;
      }
      if (round === deps.config.limits.maxReviewRounds) {
        break;
      }
      const rework = await runAuthorRound(
        deps,
        ticket,
        parsed,
        workspace,
        formatReviewFeedback(review),
      );
      costUsd += rework.costUsd;
      if (!rework.green) {
        return await block(
          deps,
          ticket,
          `Rework after review round ${round} did not pass the gate.\n\n${describeAttempts(rework)}`,
          pullRequest,
          costUsd,
        );
      }
      await deps.workspaces.commitAll(workspace, `${ticket.key}: address review round ${round}`);
      await publish(deps, workspace);
    }

    if (!approved) {
      return await block(
        deps,
        ticket,
        `The reviewer still requested changes after ${deps.config.limits.maxReviewRounds} round(s). The pull request stays open for a person: ${pullRequest.url}`,
        pullRequest,
        costUsd,
      );
    }
    await deps.tickets.transition(
      ticket,
      "In review",
      `Pull request opened: ${pullRequest.url}. The agent does not merge; a person does.`,
    );
    return finish(
      deps,
      ticket,
      "in-review",
      "pull request opened and approved by the independent reviewer",
      pullRequest,
      costUsd,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.log.error("ticket failed", { ticket: ticket.key, error: message });
    return await block(deps, ticket, `The pipeline failed: ${message}`, pullRequest, costUsd);
  } finally {
    if (workspace !== null) {
      await deps.workspaces.remove(workspace).catch((error: unknown) => {
        deps.log.warn("could not remove the worktree", {
          dir: workspace?.dir,
          error: String(error),
        });
      });
    }
  }
}

async function runAuthorRound(
  deps: LoopDeps,
  ticket: Ticket,
  parsed: ParsedTicketBody,
  workspace: Workspace,
  reviewFeedback: string | null,
): Promise<AuthorOutcome> {
  return runAuthor(
    { runner: deps.runner, gate: deps.gate, ledger: deps.ledger, log: deps.log, now: deps.now },
    {
      ticket,
      parsed,
      workspace,
      agentsMd: deps.agentsMd,
      template: deps.prompts.author,
      maxAttempts: deps.config.limits.maxAttempts,
      maxTurns: deps.config.runner.maxTurns,
      costCapUsd: deps.config.limits.costCapTicketUsd,
      reviewFeedback,
    },
  );
}

async function remainingBudget(deps: LoopDeps, ticket: Ticket): Promise<number> {
  const spent = await deps.ledger.spentForTicket(ticket.id);
  return Math.max(0.05, deps.config.limits.costCapTicketUsd - spent);
}

/** In local mode nothing leaves the machine: no push, and the PR sink only prints. */
async function publish(deps: LoopDeps, workspace: Workspace): Promise<void> {
  if (deps.config.mode === "local") {
    deps.log.info("local mode: would push", { branch: workspace.branch });
    return;
  }
  await deps.workspaces.push(workspace);
}

async function block(
  deps: LoopDeps,
  ticket: Ticket,
  reason: string,
  pullRequest: OpenedPullRequest | null,
  costUsd: number,
): Promise<TicketOutcome> {
  await deps.tickets.transition(ticket, "Blocked", reason);
  return finish(deps, ticket, "blocked", reason, pullRequest, costUsd);
}

async function finish(
  deps: LoopDeps,
  ticket: Ticket,
  outcome: TicketOutcomeKind,
  reason: string,
  pullRequest: OpenedPullRequest | null,
  costUsd: number,
): Promise<TicketOutcome> {
  await deps.ledger.record({
    at: deps.now().toISOString(),
    ticketId: ticket.id,
    ticketTitle: ticket.title,
    phase: "outcome",
    costUsd: 0,
    outcome,
    detail: reason.slice(0, 500),
    ...(pullRequest === null ? {} : { url: pullRequest.url }),
  });
  deps.log.info("ticket finished", {
    ticket: ticket.key,
    outcome,
    costUsd,
    url: pullRequest?.url ?? null,
  });
  return { ticket, outcome, reason, pullRequest, costUsd };
}

export function pullRequestBody(
  ticket: Ticket,
  parsed: ParsedTicketBody,
  author: AuthorOutcome,
): string {
  const criteria = parsed.acceptanceCriteria.map((criterion) => `- [ ] ${criterion}`).join("\n");
  const link = ticket.url === null ? ticket.key : `[${ticket.key}](${ticket.url})`;
  return [
    `Closes ${link}.`,
    "",
    "## Acceptance criteria",
    "",
    criteria,
    "",
    "## What the agent did",
    "",
    author.report.trim().length > 0 ? author.report.trim() : "(no report)",
    "",
    `Gate green after ${author.attempts.length} attempt(s), $${author.costUsd.toFixed(2)}.`,
    "",
    "---",
    "",
    "Opened by the hiveit agent in dry-run mode. It does not merge; a person does, after CI and the independent review below.",
  ].join("\n");
}
