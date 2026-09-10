import { z } from "zod";
import type { CostLedger } from "./ledger.ts";
import type { Logger } from "./log.ts";
import { buildReviewPrompt } from "./prompts.ts";
import type { AgentRunner } from "./runner.ts";
import type { ParsedTicketBody, Ticket } from "./ticket.ts";
import type { Workspace } from "./workspace.ts";

/**
 * A second, independent model run with a rubric and read-only tools. It
 * shares nothing with the author but the diff, and its answer is a
 * structured verdict the loop can act on without interpreting prose.
 */

export const REVIEW_SEVERITIES = ["blocking", "major", "minor"] as const;
export const REVIEW_AREAS = [
  "correctness",
  "security",
  "scope",
  "tests",
  "maintainability",
] as const;

export const reviewFindingSchema = z.object({
  severity: z.enum(REVIEW_SEVERITIES),
  area: z.enum(REVIEW_AREAS),
  file: z.string().nullable().default(null),
  message: z.string().min(1),
});

export const reviewVerdictSchema = z.object({
  verdict: z.enum(["approve", "request_changes"]),
  summary: z.string().default(""),
  findings: z.array(reviewFindingSchema).default([]),
});

export type ReviewFinding = z.output<typeof reviewFindingSchema>;
export type ReviewVerdict = z.output<typeof reviewVerdictSchema>;

/** The same shape, for the CLI's structured-output validation. */
export const REVIEW_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "summary", "findings"],
  properties: {
    verdict: { type: "string", enum: ["approve", "request_changes"] },
    summary: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["severity", "area", "message"],
        properties: {
          severity: { type: "string", enum: [...REVIEW_SEVERITIES] },
          area: { type: "string", enum: [...REVIEW_AREAS] },
          file: { type: ["string", "null"] },
          message: { type: "string" },
        },
      },
    },
  },
} as const;

export type ReviewOutcome =
  | (ReviewVerdict & { readonly kind: "verdict"; readonly costUsd: number; readonly turns: number })
  | {
      readonly kind: "error";
      readonly error: string;
      readonly costUsd: number;
      readonly turns: number;
    };

/** Accepts the CLI's parsed structured output, or JSON in the final message (fenced or bare). */
export function parseVerdict(value: unknown): ReviewVerdict | null {
  let candidate = value;
  if (typeof value === "string") {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(value);
    const text = fenced?.[1] ?? value;
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1) {
      return null;
    }
    try {
      candidate = JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  const parsed = reviewVerdictSchema.safeParse(candidate);
  return parsed.success ? normalizeVerdict(parsed.data) : null;
}

/**
 * The rubric's rule, enforced rather than trusted: blocking or major findings
 * mean changes are requested, and only minor ones mean approval, whatever
 * the verdict field said.
 */
export function normalizeVerdict(verdict: ReviewVerdict): ReviewVerdict {
  const serious = verdict.findings.some((finding) => finding.severity !== "minor");
  return { ...verdict, verdict: serious ? "request_changes" : "approve" };
}

export interface ReviewDeps {
  readonly runner: AgentRunner;
  readonly ledger: CostLedger;
  readonly log: Logger;
  readonly now: () => Date;
}

export interface ReviewInput {
  readonly ticket: Ticket;
  readonly parsed: ParsedTicketBody;
  readonly workspace: Workspace;
  readonly diff: string;
  readonly agentsMd: string;
  readonly template: string;
  readonly round: number;
  readonly maxTurns: number;
  readonly budgetUsd: number;
}

export async function runReview(deps: ReviewDeps, input: ReviewInput): Promise<ReviewOutcome> {
  deps.log.info("review round", { ticket: input.ticket.key, round: input.round });
  const prompt = buildReviewPrompt(input.template, {
    ticket: input.ticket,
    parsed: input.parsed,
    diff: input.diff,
    round: input.round,
    agentsMd: input.agentsMd,
  });
  const result = await deps.runner.run({
    cwd: input.workspace.dir,
    prompt,
    maxTurns: input.maxTurns,
    maxBudgetUsd: input.budgetUsd,
    readOnly: true,
    jsonSchema: REVIEW_JSON_SCHEMA,
  });
  await deps.ledger.record({
    at: deps.now().toISOString(),
    ticketId: input.ticket.id,
    ticketTitle: input.ticket.title,
    phase: "review",
    costUsd: result.costUsd,
    turns: result.turns,
    detail:
      result.error === null ? `round ${input.round}` : `round ${input.round}: ${result.error}`,
  });
  if (!result.ok) {
    return {
      kind: "error",
      error: result.error ?? "unknown error",
      costUsd: result.costUsd,
      turns: result.turns,
    };
  }
  const verdict = parseVerdict(result.structured ?? result.output);
  if (verdict === null) {
    return {
      kind: "error",
      error: "the reviewer did not answer with a valid verdict",
      costUsd: result.costUsd,
      turns: result.turns,
    };
  }
  return { kind: "verdict", ...verdict, costUsd: result.costUsd, turns: result.turns };
}

function findingLine(finding: ReviewFinding): string {
  const where = finding.file === null ? "" : ` \`${finding.file}\``;
  return `- **${finding.severity}** (${finding.area})${where}: ${finding.message}`;
}

/** The PR comment a person sees. */
export function formatReviewComment(round: number, outcome: ReviewOutcome): string {
  const header = `### Independent review, round ${round}`;
  if (outcome.kind === "error") {
    return `${header}\n\nThe reviewer could not produce a verdict: ${outcome.error}`;
  }
  const verdict = outcome.verdict === "approve" ? "Approve" : "Request changes";
  const findings =
    outcome.findings.length === 0 ? "No findings." : outcome.findings.map(findingLine).join("\n");
  return `${header}\n\n**${verdict}.** ${outcome.summary}\n\n${findings}`;
}

/** What the author is told on the next round. */
export function formatReviewFeedback(outcome: ReviewOutcome): string {
  if (outcome.kind === "error") {
    return "";
  }
  return [outcome.summary, ...outcome.findings.map(findingLine)]
    .filter((line) => line.length > 0)
    .join("\n");
}
