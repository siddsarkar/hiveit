import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changedFiles, migrationBaseline, refExists, renamedPath } from "./git.ts";
import { checksumOf } from "./migrations/lint.ts";

describe("renamedPath", () => {
  it("resolves both rename notations to the new path", () => {
    expect(renamedPath("src/{old => new}.ts")).toBe("src/new.ts");
    expect(renamedPath("{apps/a => apps/b}/index.ts")).toBe("apps/b/index.ts");
    expect(renamedPath("old.ts => new.ts")).toBe("new.ts");
    expect(renamedPath("plain.ts")).toBe("plain.ts");
  });
});

/** A throwaway repository with a base commit and one commit of changes on top. */
describe("against a real repository", () => {
  let repo: string;

  function git(...args: string[]): string {
    return execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  }

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "hiveit-gate-"));
    git("init", "-q", "-b", "main");
    git("config", "user.email", "gate@test");
    git("config", "user.name", "gate");
    mkdirSync(join(repo, "migrations"), { recursive: true });
    writeFileSync(join(repo, "migrations", "0001_a.sql"), "CREATE TABLE a (id int);\n");
    writeFileSync(join(repo, "migrations", "README.md"), "not sql\n");
    writeFileSync(join(repo, "keep.ts"), "export const a = 1;\n");
    writeFileSync(join(repo, "old.ts"), "export const old = 1;\n");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    git("switch", "-q", "-c", "topic");
    writeFileSync(join(repo, "keep.ts"), "export const a = 1;\nexport const b = 2;\n");
    writeFileSync(join(repo, "migrations", "0002_b.sql"), "CREATE TABLE b (id int);\n");
    git("mv", "old.ts", "renamed.ts");
    git("add", ".");
    git("commit", "-q", "-m", "changes");
  });

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("knows which refs exist", () => {
    expect(refExists("main", repo)).toBe(true);
    expect(refExists("nope", repo)).toBe(false);
  });

  it("lists changed files with line counts, following renames", () => {
    const changes = changedFiles("main", "HEAD", repo);
    expect(changes).toEqual(
      expect.arrayContaining([
        { path: "keep.ts", added: 1, deleted: 0 },
        { path: "migrations/0002_b.sql", added: 1, deleted: 0 },
        { path: "renamed.ts", added: 0, deleted: 0 },
      ]),
    );
    expect(changes).toHaveLength(3);
  });

  it("reads the migration baseline from the base ref, ignoring non-sql files", () => {
    const baseline = migrationBaseline("main", "migrations", repo);
    expect([...baseline.keys()]).toEqual(["0001_a.sql"]);
    expect(baseline.get("0001_a.sql")).toBe(checksumOf("CREATE TABLE a (id int);\n"));
  });

  it("fails loudly on an unknown ref", () => {
    expect(() => changedFiles("nope", "HEAD", repo)).toThrow(/git diff .* failed/);
  });
});
