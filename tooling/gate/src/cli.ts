#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { checkBlastRadius } from "./blast-radius/check.ts";
import { DEFAULT_POLICY } from "./blast-radius/policy.ts";
import { changedFiles, migrationBaseline, refExists } from "./git.ts";
import { type Engine, lintMigrations, type MigrationInput } from "./migrations/lint.ts";
import { formatBlastRadius, formatFindings } from "./report.ts";

/**
 * hiveit-gate migrations [--base <ref>]
 *   Lints apps/api/migrations. With --base, also refuses edits to migrations
 *   that ref already had, and numbering that sorts before them.
 *
 * hiveit-gate blast-radius --base <ref> [--branch <name>] [--label <name>]...
 *   Sizes the diff against the merge base and applies the policy. Enforced
 *   when the branch or labels say the PR is the agent's; otherwise a report.
 *
 * Exit 0 on pass or report, 1 on findings or violations, 2 on usage errors.
 */

const MIGRATION_DIRS: ReadonlyArray<{ engine: Engine; dir: string }> = [
  { engine: "postgres", dir: "apps/api/migrations/postgres" },
  { engine: "clickhouse", dir: "apps/api/migrations/clickhouse" },
];

interface Args {
  readonly command: string | undefined;
  readonly options: ReadonlyMap<string, string[]>;
}

function parseArgs(argv: readonly string[]): Args {
  const options = new Map<string, string[]>();
  let command: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = argv[index + 1];
      const value = next !== undefined && !next.startsWith("--") ? next : "";
      if (value.length > 0) {
        index += 1;
      }
      options.set(name, [...(options.get(name) ?? []), value]);
    } else if (command === undefined) {
      command = arg;
    }
  }
  return { command, options };
}

function usage(): never {
  console.error(
    "usage: hiveit-gate migrations [--base <ref>] | hiveit-gate blast-radius --base <ref> [--branch <name>] [--label <name>]...",
  );
  process.exit(2);
}

async function readMigrationDir(dir: string): Promise<MigrationInput[]> {
  const entries = (await readdir(dir)).filter((entry) => entry.endsWith(".sql")).sort();
  const files: MigrationInput[] = [];
  for (const name of entries) {
    files.push({ name, sql: await readFile(join(dir, name), "utf8") });
  }
  return files;
}

async function runMigrations(args: Args, cwd: string, annotations: boolean): Promise<number> {
  const base = args.options.get("base")?.[0];
  if (base !== undefined && !refExists(base, cwd)) {
    console.error(`hiveit-gate: base ref "${base}" is not available; fetch it first`);
    return 2;
  }
  let total = 0;
  for (const { engine, dir } of MIGRATION_DIRS) {
    const files = await readMigrationDir(join(cwd, dir));
    const baseline = base === undefined ? undefined : migrationBaseline(base, dir, cwd);
    const findings = lintMigrations({ engine, files, baseline });
    total += findings.length;
    console.log(`${engine}: ${files.length} migration(s), ${findings.length} finding(s)`);
    for (const line of formatFindings(findings, dir, { annotations })) {
      console.log(line);
    }
  }
  return total === 0 ? 0 : 1;
}

function runBlastRadius(args: Args, cwd: string, annotations: boolean): number {
  const base = args.options.get("base")?.[0];
  if (base === undefined) {
    usage();
  }
  if (!refExists(base, cwd)) {
    console.error(`hiveit-gate: base ref "${base}" is not available; fetch it first`);
    return 2;
  }
  const branch = args.options.get("branch")?.[0] ?? "";
  const labels = (args.options.get("label") ?? []).filter((label) => label.length > 0);
  const result = checkBlastRadius(
    changedFiles(base, "HEAD", cwd),
    { branch, labels },
    DEFAULT_POLICY,
  );
  for (const line of formatBlastRadius(result, { annotations })) {
    console.log(line);
  }
  return result.verdict === "fail" ? 1 : 0;
}

const args = parseArgs(process.argv.slice(2));
const cwd = args.options.get("repo")?.[0] ?? process.cwd();
const annotations = process.env.GITHUB_ACTIONS === "true";
const exitCode =
  args.command === "migrations"
    ? await runMigrations(args, cwd, annotations)
    : args.command === "blast-radius"
      ? runBlastRadius(args, cwd, annotations)
      : usage();
process.exit(exitCode);
