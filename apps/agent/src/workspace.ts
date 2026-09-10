import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { slugify } from "./ticket.ts";

/**
 * Each ticket is worked in its own git worktree on a fresh branch cut from
 * the remote base, so nothing the model does can touch the checkout the
 * loop itself runs from, and a failed ticket leaves no trace once removed.
 */

/**
 * Where worktrees go unless `HIVEIT_AGENT_WORKTREES_DIR` says otherwise:
 * inside the checkout, under `.claude/worktrees/`, which `.gitignore` excludes.
 * They live here rather than in the OS temp directory so a run survives a temp
 * sweep and a failed ticket is inspectable where the operator already is.
 */
export function defaultWorktreesDir(repoDir: string): string {
  return join(repoDir, ".claude", "worktrees");
}

export interface Workspace {
  readonly dir: string;
  readonly branch: string;
  /** `origin/main` or similar: what the branch was cut from and is diffed against. */
  readonly baseRef: string;
}

export interface WorkspaceManager {
  create(branch: string): Promise<Workspace>;
  /** Commits or uncommitted edits beyond the base. */
  hasChanges(workspace: Workspace): Promise<boolean>;
  /** Stages everything and commits; returns the sha, or null when there was nothing to commit. */
  commitAll(workspace: Workspace, message: string): Promise<string | null>;
  diff(workspace: Workspace): Promise<string>;
  changedFiles(workspace: Workspace): Promise<string[]>;
  push(workspace: Workspace): Promise<void>;
  remove(workspace: Workspace): Promise<void>;
}

export interface ExecResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export type ExecFn = (command: string, args: readonly string[], cwd: string) => Promise<ExecResult>;

const execFileAsync = promisify(execFile);

/** No shell: git is a real executable everywhere, and arguments never need quoting. */
export const execProcess: ExecFn = async (command, args, cwd) => {
  try {
    const { stdout, stderr } = await execFileAsync(command, [...args], {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; code?: number | string };
    return {
      stdout: failed.stdout ?? "",
      stderr: failed.stderr ?? String(error),
      exitCode: typeof failed.code === "number" ? failed.code : 1,
    };
  }
};

export interface GitWorkspaceOptions {
  readonly repoDir: string;
  readonly remote: string;
  readonly baseBranch: string;
  readonly worktreesDir: string;
  readonly exec?: ExecFn;
  /** Commit identity for the agent's commits. */
  readonly author?: { readonly name: string; readonly email: string };
}

/** The diff the reviewer reads is capped: past this it is summarised, not truncated silently. */
export const MAX_DIFF_CHARS = 120_000;

export class GitWorkspaceManager implements WorkspaceManager {
  private readonly options: GitWorkspaceOptions;
  private readonly exec: ExecFn;
  private readonly author: { readonly name: string; readonly email: string };

  constructor(options: GitWorkspaceOptions) {
    this.options = options;
    this.exec = options.exec ?? execProcess;
    this.author = options.author ?? { name: "hiveit agent", email: "agent@hiveit.local" };
  }

  async create(branch: string): Promise<Workspace> {
    const { repoDir, remote, baseBranch, worktreesDir } = this.options;
    const baseRef = `${remote}/${baseBranch}`;
    await this.git(repoDir, ["fetch", "--no-tags", remote, baseBranch]);
    const dir = join(worktreesDir, slugify(branch, 80));
    // A previous run may have died mid-ticket; start from nothing.
    await rm(dir, { recursive: true, force: true });
    await this.git(repoDir, ["worktree", "prune"]);
    await this.tryGit(repoDir, ["branch", "-D", branch]);
    await this.git(repoDir, ["worktree", "add", "-b", branch, dir, baseRef]);
    return { dir, branch, baseRef };
  }

  async hasChanges(workspace: Workspace): Promise<boolean> {
    const status = await this.git(workspace.dir, ["status", "--porcelain"]);
    if (status.trim().length > 0) {
      return true;
    }
    const ahead = await this.git(workspace.dir, [
      "rev-list",
      "--count",
      `${workspace.baseRef}..HEAD`,
    ]);
    return Number(ahead.trim()) > 0;
  }

  async commitAll(workspace: Workspace, message: string): Promise<string | null> {
    await this.git(workspace.dir, ["add", "-A"]);
    const staged = await this.git(workspace.dir, ["diff", "--cached", "--name-only"]);
    if (staged.trim().length === 0) {
      return null;
    }
    await this.git(workspace.dir, [
      "-c",
      `user.name=${this.author.name}`,
      "-c",
      `user.email=${this.author.email}`,
      "commit",
      "--quiet",
      "--no-verify",
      "-m",
      message,
    ]);
    return (await this.git(workspace.dir, ["rev-parse", "HEAD"])).trim();
  }

  async diff(workspace: Workspace): Promise<string> {
    const diff = await this.git(workspace.dir, ["diff", `${workspace.baseRef}...HEAD`]);
    if (diff.length <= MAX_DIFF_CHARS) {
      return diff;
    }
    const files = await this.changedFiles(workspace);
    return `${diff.slice(0, MAX_DIFF_CHARS)}\n\n[diff truncated at ${MAX_DIFF_CHARS} characters; ${files.length} files changed: ${files.join(", ")}]`;
  }

  async changedFiles(workspace: Workspace): Promise<string[]> {
    const output = await this.git(workspace.dir, [
      "diff",
      "--name-only",
      `${workspace.baseRef}...HEAD`,
    ]);
    return output.split("\n").filter((line) => line.trim().length > 0);
  }

  async push(workspace: Workspace): Promise<void> {
    await this.git(workspace.dir, [
      "push",
      "--set-upstream",
      this.options.remote,
      workspace.branch,
    ]);
  }

  async remove(workspace: Workspace): Promise<void> {
    await this.tryGit(this.options.repoDir, ["worktree", "remove", "--force", workspace.dir]);
    await rm(workspace.dir, { recursive: true, force: true });
    await this.tryGit(this.options.repoDir, ["worktree", "prune"]);
    await this.tryGit(this.options.repoDir, ["branch", "-D", workspace.branch]);
  }

  private async git(cwd: string, args: readonly string[]): Promise<string> {
    const result = await this.exec("git", args, cwd);
    if (result.exitCode !== 0) {
      throw new Error(`git ${args.join(" ")} failed (${result.exitCode}): ${result.stderr.trim()}`);
    }
    return result.stdout;
  }

  private async tryGit(cwd: string, args: readonly string[]): Promise<void> {
    await this.exec("git", args, cwd);
  }
}
