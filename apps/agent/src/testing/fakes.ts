import { type AgentConfig, loadAgentConfig } from "../config.ts";
import type { Gate, GateResult } from "../gate.ts";
import type { OpenedPullRequest, PullRequestDraft, PullRequests } from "../pull-requests.ts";
import type { AgentRunner, RunRequest, RunResult } from "../runner.ts";
import type { Ticket, TicketStatus } from "../ticket.ts";
import type { TicketSource } from "../tickets/source.ts";
import type { Workspace, WorkspaceManager } from "../workspace.ts";

/** Test doubles for every interface the loop depends on. Not shipped. */

export const FIXED_NOW = new Date("2026-09-10T12:00:00.000Z");

export function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "ticket-1.md",
    key: "T-1",
    title: "Add a byte formatter",
    body: [
      "Numbers in the dashboard should read as sizes.",
      "",
      "## Acceptance criteria",
      "- `formatBytes(1536)` returns `1.5 KB` in the dashboard format helpers",
      "- `formatBytes(0)` returns `0 B` and negative input throws a RangeError",
    ].join("\n"),
    priority: 2,
    tags: [],
    url: null,
    ...overrides,
  };
}

export function testConfig(env: Readonly<Record<string, string>> = {}): AgentConfig {
  return loadAgentConfig(
    {
      HIVEIT_AGENT_MODE: "dry-run",
      GITHUB_TOKEN: "ghp_test",
      GITHUB_REPOSITORY: "acme/hiveit",
      HIVEIT_AGENT_MAX_ATTEMPTS: "3",
      HIVEIT_AGENT_MAX_REVIEW_ROUNDS: "2",
      HIVEIT_AGENT_COST_CAP_TICKET_USD: "10",
      HIVEIT_AGENT_COST_CAP_DAY_USD: "50",
      ...env,
    },
    "/repo",
  );
}

export function okRun(overrides: Partial<RunResult> = {}): RunResult {
  return {
    ok: true,
    output: "Implemented and tested.",
    structured: null,
    costUsd: 0.5,
    turns: 5,
    sessionId: "session",
    error: null,
    ...overrides,
  };
}

export function failedRun(error: string, costUsd = 0.1): RunResult {
  return okRun({ ok: false, output: "", error, costUsd, turns: 1 });
}

/** Answers each run with the next scripted result; a function may inspect the request. */
export class ScriptedRunner implements AgentRunner {
  readonly requests: RunRequest[] = [];
  private readonly script: Array<RunResult | ((request: RunRequest) => RunResult)>;

  constructor(script: Array<RunResult | ((request: RunRequest) => RunResult)>) {
    this.script = [...script];
  }

  async run(request: RunRequest): Promise<RunResult> {
    this.requests.push(request);
    const next = this.script.shift();
    if (next === undefined) {
      throw new Error("ScriptedRunner: no scripted result left for this run");
    }
    return typeof next === "function" ? next(request) : next;
  }
}

export function greenGate(): GateResult {
  return { green: true, output: "all green", failedCommand: null, durationMs: 1000 };
}

export function redGate(output = "FAIL src/x.test.ts", failedCommand = "pnpm check"): GateResult {
  return { green: false, output, failedCommand, durationMs: 1000 };
}

export class ScriptedGate implements Gate {
  readonly checks: Workspace[] = [];
  private readonly results: GateResult[];

  constructor(results: GateResult[]) {
    this.results = [...results];
  }

  async check(workspace: Workspace): Promise<GateResult> {
    this.checks.push(workspace);
    const next = this.results.shift();
    if (next === undefined) {
      throw new Error("ScriptedGate: no scripted result left for this check");
    }
    return next;
  }
}

export class FakeWorkspaces implements WorkspaceManager {
  readonly created: Workspace[] = [];
  readonly removed: Workspace[] = [];
  readonly pushed: Workspace[] = [];
  readonly commits: string[] = [];
  changes = true;
  diffText = "diff --git a/x b/x";
  createError: Error | null = null;

  async create(branch: string): Promise<Workspace> {
    if (this.createError !== null) {
      throw this.createError;
    }
    const workspace = { dir: `/worktrees/${branch}`, branch, baseRef: "origin/main" };
    this.created.push(workspace);
    return workspace;
  }

  async hasChanges(): Promise<boolean> {
    return this.changes;
  }

  async commitAll(_workspace: Workspace, message: string): Promise<string | null> {
    this.commits.push(message);
    return `sha-${this.commits.length}`;
  }

  async diff(): Promise<string> {
    return this.diffText;
  }

  async changedFiles(): Promise<string[]> {
    return ["x.ts"];
  }

  async push(workspace: Workspace): Promise<void> {
    this.pushed.push(workspace);
  }

  async remove(workspace: Workspace): Promise<void> {
    this.removed.push(workspace);
  }
}

export class RecordingPullRequests implements PullRequests {
  readonly opened: PullRequestDraft[] = [];
  readonly comments: Array<{ number: number; body: string }> = [];

  async open(draft: PullRequestDraft): Promise<OpenedPullRequest> {
    this.opened.push(draft);
    const number = this.opened.length;
    return { number, url: `https://github.com/acme/hiveit/pull/${number}` };
  }

  async comment(number: number, body: string): Promise<void> {
    this.comments.push({ number, body });
  }
}

export class InMemoryTicketSource implements TicketSource {
  readonly transitions: Array<{ key: string; status: TicketStatus; note: string | null }> = [];
  listCalls = 0;
  private readonly tickets: Ticket[];

  constructor(tickets: Ticket[]) {
    this.tickets = tickets;
  }

  async listReady(): Promise<Ticket[]> {
    this.listCalls += 1;
    return [...this.tickets];
  }

  async transition(ticket: Ticket, status: TicketStatus, note: string | null): Promise<void> {
    this.transitions.push({ key: ticket.key, status, note });
  }

  /** The latest status a ticket was moved to, or null. */
  statusOf(key: string): TicketStatus | null {
    return [...this.transitions].reverse().find((t) => t.key === key)?.status ?? null;
  }
}

export const TEST_PROMPTS = {
  author:
    "AUTHOR {{ticket_key}} {{ticket_title}} attempt {{attempt}}/{{max_attempts}} on {{branch}}\n{{previous_failure}}\n{{review_feedback}}\n{{acceptance_criteria}}\n{{agents_md}}",
  review: "REVIEW {{ticket_key}} round {{round}}\n{{diff}}\n{{acceptance_criteria}}\n{{agents_md}}",
};

/** A structured verdict the way the CLI hands it back. */
export function verdict(
  kind: "approve" | "request_changes",
  findings: Array<{ severity: "blocking" | "major" | "minor"; message: string }> = [],
): RunResult {
  return okRun({
    output: "",
    structured: {
      verdict: kind,
      summary: kind === "approve" ? "Looks right." : "Needs work.",
      findings: findings.map((finding) => ({
        severity: finding.severity,
        area: "correctness",
        file: "src/x.ts",
        message: finding.message,
      })),
    },
    costUsd: 0.25,
    turns: 3,
  });
}
