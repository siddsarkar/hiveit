import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { FileChange } from "./blast-radius/check.ts";
import type { MigrationBaseline } from "./migrations/lint.ts";

/** The shell-outs the CLI needs. Kept together so everything else stays pure. */

function git(args: readonly string[], cwd: string): string {
  try {
    return execFileSync("git", [...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? "";
    throw new Error(`git ${args.join(" ")} failed: ${stderr.trim() || String(error)}`);
  }
}

/** True when the ref resolves; CI must fetch the base branch for the gate to compare against it. */
export function refExists(ref: string, cwd: string): boolean {
  try {
    git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], cwd);
    return true;
  } catch {
    return false;
  }
}

/** Files changed between the merge base of `base` and `head`, with line counts. */
export function changedFiles(base: string, head: string, cwd: string): FileChange[] {
  const output = git(["diff", "--numstat", "-M", `${base}...${head}`], cwd);
  const changes: FileChange[] = [];
  for (const line of output.split("\n")) {
    if (line.trim().length === 0) {
      continue;
    }
    const [added = "0", deleted = "0", ...rest] = line.split("\t");
    changes.push({
      path: renamedPath(rest.join("\t")),
      // Binary files show as "-": they count as a file, not as lines.
      added: added === "-" ? 0 : Number(added),
      deleted: deleted === "-" ? 0 : Number(deleted),
    });
  }
  return changes;
}

/** `dir/{old => new}.ts` and `old => new` both resolve to the new path. */
export function renamedPath(raw: string): string {
  const braced = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(raw);
  if (braced !== null) {
    return `${braced[1] ?? ""}${braced[3] ?? ""}${braced[4] ?? ""}`.replaceAll("//", "/");
  }
  const plain = / => (.+)$/.exec(raw);
  return plain?.[1] ?? raw;
}

/** The migration files as they exist at `ref`: name -> sha256 of contents. */
export function migrationBaseline(ref: string, dir: string, cwd: string): MigrationBaseline {
  const listing = git(["ls-tree", "-r", "--name-only", ref, "--", dir], cwd);
  const baseline = new Map<string, string>();
  for (const path of listing.split("\n")) {
    if (!path.endsWith(".sql")) {
      continue;
    }
    const sql = git(["show", `${ref}:${path}`], cwd);
    baseline.set(
      path.slice(path.lastIndexOf("/") + 1),
      createHash("sha256").update(sql).digest("hex"),
    );
  }
  return baseline;
}
