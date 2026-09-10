import { z } from "zod";

/**
 * Everything the loop needs, from the environment, validated once at start.
 * Two settings matter more than the rest: HIVEIT_AGENT_PAUSED is the kill
 * switch, and HIVEIT_AGENT_MODE decides whether anything leaves the machine.
 */

export const AGENT_MODES = ["local", "dry-run"] as const;
/**
 * `local`: a real run in a throwaway worktree, but tickets are never
 * written to, nothing is pushed and no PR is opened. For watching it work.
 * `dry-run`: tickets move, branches are pushed, PRs are opened, and it
 * never merges. The mode for the first weeks in production.
 */
export type AgentMode = (typeof AGENT_MODES)[number];

const booleanString = z.enum(["true", "false"]).transform((value) => value === "true");
const positiveInt = z.coerce.number().int().positive();
const money = z.coerce.number().positive();

const envSchema = z
  .object({
    HIVEIT_AGENT_MODE: z.enum(AGENT_MODES).default("dry-run"),
    HIVEIT_AGENT_PAUSED: booleanString.default(false),
    HIVEIT_AGENT_TICKETS: z.enum(["file", "notion"]).default("file"),
    HIVEIT_AGENT_TICKETS_DIR: z.string().min(1).default("tickets"),
    NOTION_TOKEN: z.string().min(1).optional(),
    NOTION_DATA_SOURCE_ID: z.string().min(1).optional(),
    GITHUB_TOKEN: z.string().min(1).optional(),
    GITHUB_REPOSITORY: z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/, "expected owner/name")
      .optional(),
    HIVEIT_AGENT_REPO_DIR: z.string().min(1).optional(),
    HIVEIT_AGENT_BASE_BRANCH: z.string().min(1).default("main"),
    HIVEIT_AGENT_REMOTE: z.string().min(1).default("origin"),
    HIVEIT_AGENT_STATE_DIR: z.string().min(1).default(".agent-state"),
    HIVEIT_AGENT_WORKTREES_DIR: z.string().min(1).optional(),
    HIVEIT_AGENT_CLAUDE_BIN: z.string().min(1).default("claude"),
    HIVEIT_AGENT_MODEL: z.string().min(1).optional(),
    HIVEIT_AGENT_MAX_TURNS: positiveInt.max(500).default(80),
    HIVEIT_AGENT_RUN_TIMEOUT_MINUTES: positiveInt.max(240).default(45),
    HIVEIT_AGENT_MAX_ATTEMPTS: positiveInt.max(10).default(3),
    HIVEIT_AGENT_MAX_REVIEW_ROUNDS: z.coerce.number().int().min(0).max(5).default(2),
    HIVEIT_AGENT_MAX_TICKETS_PER_TICK: positiveInt.max(20).default(1),
    HIVEIT_AGENT_COST_CAP_TICKET_USD: money.default(10),
    HIVEIT_AGENT_COST_CAP_DAY_USD: money.default(50),
    HIVEIT_AGENT_INSTALL_COMMAND: z
      .string()
      .default("pnpm install --frozen-lockfile --prefer-offline"),
    HIVEIT_AGENT_CHECK_COMMAND: z.string().default("pnpm check"),
    SLACK_WEBHOOK_URL: z.url().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.HIVEIT_AGENT_TICKETS === "notion") {
      for (const name of ["NOTION_TOKEN", "NOTION_DATA_SOURCE_ID"] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [name],
            message: "required for the notion ticket source",
          });
        }
      }
    }
    if (env.HIVEIT_AGENT_MODE === "dry-run") {
      for (const name of ["GITHUB_TOKEN", "GITHUB_REPOSITORY"] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [name],
            message: "required to open pull requests in dry-run mode",
          });
        }
      }
    }
  });

export interface AgentConfig {
  readonly mode: AgentMode;
  readonly paused: boolean;
  readonly tickets:
    | { readonly kind: "file"; readonly dir: string }
    | { readonly kind: "notion"; readonly token: string; readonly dataSourceId: string };
  readonly github: { readonly token: string; readonly repository: string } | null;
  readonly repo: {
    readonly dir: string;
    readonly baseBranch: string;
    readonly remote: string;
    readonly worktreesDir: string | null;
  };
  readonly stateDir: string;
  readonly runner: {
    readonly bin: string;
    readonly model: string | null;
    readonly maxTurns: number;
    readonly timeoutMs: number;
  };
  readonly limits: {
    readonly maxAttempts: number;
    readonly maxReviewRounds: number;
    readonly maxTicketsPerTick: number;
    readonly costCapTicketUsd: number;
    readonly costCapDayUsd: number;
  };
  readonly gate: { readonly installCommand: string; readonly checkCommand: string };
  readonly digest: { readonly slackWebhookUrl: string | null };
}

export class AgentConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentConfigError";
  }
}

/** Names the offending variables but never echoes their values. */
export function loadAgentConfig(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): AgentConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new AgentConfigError(`Invalid agent configuration:\n${z.prettifyError(result.error)}`);
  }
  const parsed = result.data;
  return {
    mode: parsed.HIVEIT_AGENT_MODE,
    paused: parsed.HIVEIT_AGENT_PAUSED,
    tickets:
      parsed.HIVEIT_AGENT_TICKETS === "notion"
        ? {
            kind: "notion",
            token: parsed.NOTION_TOKEN ?? "",
            dataSourceId: parsed.NOTION_DATA_SOURCE_ID ?? "",
          }
        : { kind: "file", dir: parsed.HIVEIT_AGENT_TICKETS_DIR },
    github:
      parsed.GITHUB_TOKEN !== undefined && parsed.GITHUB_REPOSITORY !== undefined
        ? { token: parsed.GITHUB_TOKEN, repository: parsed.GITHUB_REPOSITORY }
        : null,
    repo: {
      dir: parsed.HIVEIT_AGENT_REPO_DIR ?? cwd,
      baseBranch: parsed.HIVEIT_AGENT_BASE_BRANCH,
      remote: parsed.HIVEIT_AGENT_REMOTE,
      worktreesDir: parsed.HIVEIT_AGENT_WORKTREES_DIR ?? null,
    },
    stateDir: parsed.HIVEIT_AGENT_STATE_DIR,
    runner: {
      bin: parsed.HIVEIT_AGENT_CLAUDE_BIN,
      model: parsed.HIVEIT_AGENT_MODEL ?? null,
      maxTurns: parsed.HIVEIT_AGENT_MAX_TURNS,
      timeoutMs: parsed.HIVEIT_AGENT_RUN_TIMEOUT_MINUTES * 60_000,
    },
    limits: {
      maxAttempts: parsed.HIVEIT_AGENT_MAX_ATTEMPTS,
      maxReviewRounds: parsed.HIVEIT_AGENT_MAX_REVIEW_ROUNDS,
      maxTicketsPerTick: parsed.HIVEIT_AGENT_MAX_TICKETS_PER_TICK,
      costCapTicketUsd: parsed.HIVEIT_AGENT_COST_CAP_TICKET_USD,
      costCapDayUsd: parsed.HIVEIT_AGENT_COST_CAP_DAY_USD,
    },
    gate: {
      installCommand: parsed.HIVEIT_AGENT_INSTALL_COMMAND,
      checkCommand: parsed.HIVEIT_AGENT_CHECK_COMMAND,
    },
    digest: { slackWebhookUrl: parsed.SLACK_WEBHOOK_URL ?? null },
  };
}
