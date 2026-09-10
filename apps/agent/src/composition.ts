import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentConfig } from "./config.ts";
import { CommandGate } from "./gate.ts";
import { FileLedger } from "./ledger.ts";
import type { Logger } from "./log.ts";
import type { LoopDeps } from "./loop.ts";
import { loadPromptTemplates } from "./prompts.ts";
import { GitHubPullRequests, PrintingPullRequests, type PullRequests } from "./pull-requests.ts";
import { agentGitIdentity, ClaudeCodeRunner } from "./runner.ts";
import { FileTicketSource } from "./tickets/file-source.ts";
import { NotionTicketSource } from "./tickets/notion-source.ts";
import { ReadOnlyTicketSource, type TicketSource } from "./tickets/source.ts";
import { GitWorkspaceManager, type Workspace } from "./workspace.ts";

/** Production wiring. Everything here has a fake on the other side of its interface. */
export async function createLoopDeps(config: AgentConfig, log: Logger): Promise<LoopDeps> {
  const now = (): Date => new Date();

  const rawTickets: TicketSource =
    config.tickets.kind === "notion"
      ? new NotionTicketSource({
          token: config.tickets.token,
          dataSourceId: config.tickets.dataSourceId,
        })
      : new FileTicketSource(join(config.repo.dir, config.tickets.dir), now);
  const tickets = config.mode === "local" ? new ReadOnlyTicketSource(rawTickets, log) : rawTickets;

  const pullRequests: PullRequests =
    config.mode === "local" || config.github === null
      ? new PrintingPullRequests(log)
      : new GitHubPullRequests({
          token: config.github.token,
          repository: config.github.repository,
        });

  const author = { name: "hiveit agent", email: "agent@hiveit.local" };

  const gateCommands = (workspace: Workspace): string[] => [
    config.gate.installCommand,
    config.gate.checkCommand,
    `pnpm gate:migrations --base ${workspace.baseRef}`,
    `pnpm gate:blast-radius --base ${workspace.baseRef} --branch ${workspace.branch}`,
  ];

  return {
    config,
    tickets,
    workspaces: new GitWorkspaceManager({
      repoDir: config.repo.dir,
      remote: config.repo.remote,
      baseBranch: config.repo.baseBranch,
      worktreesDir: config.repo.worktreesDir ?? join(tmpdir(), "hiveit-agent", "worktrees"),
      author,
    }),
    runner: new ClaudeCodeRunner({
      bin: config.runner.bin,
      model: config.runner.model,
      timeoutMs: config.runner.timeoutMs,
      env: agentGitIdentity(author.name, author.email),
    }),
    gate: new CommandGate({ commands: gateCommands, timeoutMs: config.runner.timeoutMs }),
    pullRequests,
    ledger: new FileLedger(join(config.repo.dir, config.stateDir, "ledger.jsonl")),
    prompts: await loadPromptTemplates(),
    agentsMd: await readFile(join(config.repo.dir, "AGENTS.md"), "utf8"),
    log,
    now,
  };
}
