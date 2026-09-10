import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultWorktreesDir, GitWorkspaceManager, MAX_DIFF_CHARS } from "./workspace.ts";

/**
 * A bare "remote", a clone the loop runs from, and a worktrees directory:
 * the real shapes, on disk, in a temp folder.
 */
describe("GitWorkspaceManager", () => {
  let root: string;
  let remote: string;
  let repo: string;
  let manager: GitWorkspaceManager;

  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", args, { cwd, encoding: "utf8" });

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "hiveit-ws-"));
    remote = join(root, "remote.git");
    repo = join(root, "repo");
    git(root, "init", "-q", "--bare", "-b", "main", remote);
    git(root, "clone", "-q", remote, repo);
    git(repo, "config", "user.email", "t@test");
    git(repo, "config", "user.name", "t");
    await writeFile(join(repo, "README.md"), "base\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "base");
    git(repo, "push", "-q", "-u", "origin", "main");
    manager = new GitWorkspaceManager({
      repoDir: repo,
      remote: "origin",
      baseBranch: "main",
      worktreesDir: join(root, "worktrees"),
    });
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("cuts a fresh branch from the remote base into its own directory", async () => {
    const workspace = await manager.create("agent/t-1-thing");
    expect(existsSync(join(workspace.dir, "README.md"))).toBe(true);
    expect(git(workspace.dir, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("agent/t-1-thing");
    expect(workspace.baseRef).toBe("origin/main");
    expect(await manager.hasChanges(workspace)).toBe(false);
    expect(await manager.commitAll(workspace, "nothing")).toBeNull();

    await writeFile(join(workspace.dir, "feature.ts"), "export const x = 1;\n");
    expect(await manager.hasChanges(workspace)).toBe(true);
    const sha = await manager.commitAll(workspace, "T-1: add feature");
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await manager.changedFiles(workspace)).toEqual(["feature.ts"]);
    expect(await manager.diff(workspace)).toContain("+export const x = 1;");
    expect(git(workspace.dir, "log", "-1", "--format=%an <%ae>").trim()).toBe(
      "hiveit agent <agent@hiveit.local>",
    );

    await manager.push(workspace);
    expect(git(remote, "branch", "--list", "agent/t-1-thing").trim()).toContain("agent/t-1-thing");

    await manager.remove(workspace);
    expect(existsSync(workspace.dir)).toBe(false);
    expect(git(repo, "branch", "--list", "agent/t-1-thing").trim()).toBe("");
  });

  it("starts clean when a previous run left the branch and directory behind", async () => {
    const first = await manager.create("agent/t-2");
    await writeFile(join(first.dir, "leftover.ts"), "x");
    await manager.commitAll(first, "leftover");
    // Not removed: simulate a crash. Then create again.
    const second = await manager.create("agent/t-2");
    expect(second.dir).toBe(first.dir);
    expect(existsSync(join(second.dir, "leftover.ts"))).toBe(false);
    expect(await manager.hasChanges(second)).toBe(false);
    await manager.remove(second);
  });

  it("truncates a huge diff but names every file", async () => {
    const workspace = await manager.create("agent/t-3");
    await writeFile(join(workspace.dir, "big.txt"), "x".repeat(MAX_DIFF_CHARS + 1000));
    await manager.commitAll(workspace, "big");
    const diff = await manager.diff(workspace);
    expect(diff.length).toBeLessThan(MAX_DIFF_CHARS + 500);
    expect(diff).toContain("[diff truncated");
    expect(diff).toContain("big.txt");
    await manager.remove(workspace);
  });

  it("fails loudly when git fails", async () => {
    const broken = new GitWorkspaceManager({
      repoDir: repo,
      remote: "nowhere",
      baseBranch: "main",
      worktreesDir: join(root, "worktrees"),
    });
    await expect(broken.create("agent/t-4")).rejects.toThrow(/git fetch .* failed/);
  });

  it("keeps the loop's own checkout untouched", async () => {
    expect((await readFile(join(repo, "README.md"), "utf8")).trim()).toBe("base");
    expect(git(repo, "status", "--porcelain").trim()).toBe("");
  });
});

describe("defaultWorktreesDir", () => {
  it("keeps worktrees inside the checkout, where .gitignore excludes them", () => {
    expect(defaultWorktreesDir(join("/srv", "hiveit"))).toBe(
      join("/srv", "hiveit", ".claude", "worktrees"),
    );
  });
});
