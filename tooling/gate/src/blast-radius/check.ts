import { matchesAny } from "../glob.ts";
import type { BlastRadiusPolicy } from "./policy.ts";

export interface FileChange {
  /** Repo-relative, forward slashes; for renames, the new path. */
  readonly path: string;
  readonly added: number;
  readonly deleted: number;
}

export interface PullRequestFacts {
  /** The head branch name, e.g. `agent/42-add-retention-export`. */
  readonly branch: string;
  readonly labels: readonly string[];
}

export interface ProtectedTouch {
  readonly path: string;
  readonly glob: string;
  readonly reason: string;
}

export type ViolationKind = "protected-path" | "too-many-files" | "too-many-lines";

export interface Violation {
  readonly kind: ViolationKind;
  readonly message: string;
  readonly paths: readonly string[];
}

export interface BlastRadiusResult {
  /** True when the PR is the agent's, so the limits are binding. */
  readonly enforced: boolean;
  /** True when a person marked the PR for the restricted pipeline. */
  readonly protectedAllowed: boolean;
  readonly files: number;
  readonly lines: number;
  readonly protectedTouches: readonly ProtectedTouch[];
  readonly violations: readonly Violation[];
  /** `fail` only ever happens while enforced; humans get a `report`. */
  readonly verdict: "pass" | "fail" | "report";
}

/** Whether this PR is the agent's: by branch prefix, or by a label a person put on it. */
export function isAgentPullRequest(facts: PullRequestFacts, policy: BlastRadiusPolicy): boolean {
  return (
    facts.branch.startsWith(policy.enforcedBranchPrefix) ||
    facts.labels.includes(policy.labels.agent)
  );
}

/**
 * The decision, as a pure function of the diff and the PR's facts. Humans
 * always get a report; the agent gets a verdict. The restricted label lets a
 * protected path through but never lifts the size caps: a restricted ticket
 * is still one ticket.
 */
export function checkBlastRadius(
  changes: readonly FileChange[],
  facts: PullRequestFacts,
  policy: BlastRadiusPolicy,
): BlastRadiusResult {
  const enforced = isAgentPullRequest(facts, policy);
  const protectedAllowed = facts.labels.includes(policy.labels.restricted);
  const files = changes.length;
  const lines = changes.reduce((sum, change) => sum + change.added + change.deleted, 0);

  const protectedTouches: ProtectedTouch[] = [];
  for (const change of changes) {
    const glob = matchesAny(
      change.path,
      policy.protectedPaths.map((entry) => entry.glob),
    );
    if (glob !== null) {
      const entry = policy.protectedPaths.find((candidate) => candidate.glob === glob);
      protectedTouches.push({ path: change.path, glob, reason: entry?.reason ?? "" });
    }
  }

  const violations: Violation[] = [];
  if (protectedTouches.length > 0 && !protectedAllowed) {
    violations.push({
      kind: "protected-path",
      message: `touches ${protectedTouches.length} protected path(s); these need a "${policy.labels.restricted}" ticket`,
      paths: protectedTouches.map((touch) => touch.path),
    });
  }
  if (files > policy.maxChangedFiles) {
    violations.push({
      kind: "too-many-files",
      message: `changes ${files} files; the limit for one PR is ${policy.maxChangedFiles}`,
      paths: [],
    });
  }
  if (lines > policy.maxChangedLines) {
    violations.push({
      kind: "too-many-lines",
      message: `changes ${lines} lines; the limit for one PR is ${policy.maxChangedLines}`,
      paths: [],
    });
  }

  const verdict = !enforced ? "report" : violations.length === 0 ? "pass" : "fail";
  return { enforced, protectedAllowed, files, lines, protectedTouches, violations, verdict };
}
