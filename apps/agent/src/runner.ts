import { z } from "zod";
import { runProcess } from "./process.ts";

/**
 * Runs Claude Code non-interactively: prompt on stdin, one JSON result on
 * stdout. The author run may edit and run commands inside its worktree but
 * may not push, use `gh` or reach the network; the reviewer run may only
 * read. Every run carries a hard dollar budget and a turn limit, so a run
 * that loses its way costs a bounded amount and ends.
 */

export interface RunRequest {
  readonly cwd: string;
  readonly prompt: string;
  readonly maxTurns: number;
  readonly maxBudgetUsd: number;
  readonly readOnly: boolean;
  /** When given, the CLI validates the final answer against it and returns it parsed. */
  readonly jsonSchema?: Readonly<Record<string, unknown>>;
}

export interface RunResult {
  readonly ok: boolean;
  /** The model's final message. */
  readonly output: string;
  /** The parsed structured answer when a schema was requested, else null. */
  readonly structured: unknown;
  readonly costUsd: number;
  readonly turns: number;
  readonly sessionId: string | null;
  /** Why `ok` is false: the model's own error, a timeout, or unparseable output. */
  readonly error: string | null;
}

export interface AgentRunner {
  run(request: RunRequest): Promise<RunResult>;
}

export interface SpawnOutcome {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
}

export type SpawnFn = (
  bin: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly input: string;
    readonly timeoutMs: number;
    readonly env?: NodeJS.ProcessEnv;
  },
) => Promise<SpawnOutcome>;

/**
 * Commits the model makes inside its worktree are the agent's, not the
 * operator's: git reads its identity from these before any config file.
 */
export function agentGitIdentity(name: string, email: string): NodeJS.ProcessEnv {
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  };
}

/**
 * The reviewer's world: read, search, and a few git commands. Nothing that
 * writes. Under the no-prompt permission mode a tool is denied unless it is
 * allowed by name, so the read tools are listed as well as the commands.
 */
export const READ_ONLY_TOOLS = ["Read", "Grep", "Glob", "Bash"] as const;
export const READ_ONLY_ALLOWED_TOOLS = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git status:*)",
  "Bash(pnpm exec vitest run:*)",
] as const;

/** The author may do anything inside its worktree except talk to the outside. */
export const AUTHOR_DISALLOWED_TOOLS = [
  "Bash(git push:*)",
  "Bash(gh:*)",
  "WebFetch",
  "WebSearch",
] as const;

export function buildClaudeArgs(request: RunRequest, model: string | null): string[] {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--max-turns",
    String(request.maxTurns),
    "--max-budget-usd",
    request.maxBudgetUsd.toFixed(2),
    "--no-session-persistence",
  ];
  if (model !== null) {
    args.push("--model", model);
  }
  if (request.readOnly) {
    args.push("--tools", READ_ONLY_TOOLS.join(","));
    args.push("--allowedTools", ...READ_ONLY_ALLOWED_TOOLS);
    args.push("--permission-mode", "dontAsk");
  } else {
    args.push("--dangerously-skip-permissions");
    args.push("--disallowedTools", ...AUTHOR_DISALLOWED_TOOLS);
  }
  if (request.jsonSchema !== undefined) {
    args.push("--json-schema", JSON.stringify(request.jsonSchema));
  }
  return args;
}

const resultSchema = z.looseObject({
  type: z.literal("result"),
  is_error: z.boolean(),
  result: z.string().default(""),
  total_cost_usd: z.number().min(0).default(0),
  num_turns: z.number().int().min(0).default(0),
  session_id: z.string().optional(),
  structured_output: z.unknown().optional(),
});

/** Finds the result object in stdout; the CLI prints exactly one, but anything else is tolerated. */
export function parseClaudeResult(stdout: string): RunResult {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start === -1 || end === -1) {
    return failure("no JSON result in output");
  }
  let candidate: unknown;
  try {
    candidate = JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return failure("result was not valid JSON");
  }
  const parsed = resultSchema.safeParse(candidate);
  if (!parsed.success) {
    return failure(`result had an unexpected shape: ${z.prettifyError(parsed.error)}`);
  }
  const value = parsed.data;
  return {
    ok: !value.is_error,
    output: value.result,
    structured: value.structured_output ?? null,
    costUsd: value.total_cost_usd,
    turns: value.num_turns,
    sessionId: value.session_id ?? null,
    error: value.is_error ? value.result || "the run reported an error" : null,
  };
}

function failure(error: string): RunResult {
  return { ok: false, output: "", structured: null, costUsd: 0, turns: 0, sessionId: null, error };
}

export interface ClaudeCodeRunnerOptions {
  readonly bin: string;
  readonly model: string | null;
  readonly timeoutMs: number;
  /** Added to the process environment of every run, e.g. the git identity. */
  readonly env?: NodeJS.ProcessEnv;
  readonly spawn?: SpawnFn;
}

/** The CLI is a `.cmd` shim on Windows, which only a shell can start. */
const spawnClaude: SpawnFn = (bin, args, options) =>
  runProcess({
    command: bin,
    args,
    shell: process.platform === "win32",
    cwd: options.cwd,
    input: options.input,
    env: options.env === undefined ? process.env : { ...process.env, ...options.env },
    timeoutMs: options.timeoutMs,
  });

export class ClaudeCodeRunner implements AgentRunner {
  private readonly options: ClaudeCodeRunnerOptions;
  private readonly spawnFn: SpawnFn;

  constructor(options: ClaudeCodeRunnerOptions) {
    this.options = options;
    this.spawnFn = options.spawn ?? spawnClaude;
  }

  async run(request: RunRequest): Promise<RunResult> {
    const outcome = await this.spawnFn(
      this.options.bin,
      buildClaudeArgs(request, this.options.model),
      {
        cwd: request.cwd,
        input: request.prompt,
        timeoutMs: this.options.timeoutMs,
        env: this.options.env,
      },
    );
    if (outcome.timedOut) {
      return failure(
        `the run exceeded ${Math.round(this.options.timeoutMs / 60_000)} minutes and was stopped`,
      );
    }
    const result = parseClaudeResult(outcome.stdout);
    if (result.error !== null && outcome.exitCode !== 0) {
      const stderr = outcome.stderr.trim().slice(-2000);
      return {
        ...result,
        error: `${result.error}${stderr.length > 0 ? `; stderr: ${stderr}` : ""}`,
      };
    }
    return result;
  }
}
