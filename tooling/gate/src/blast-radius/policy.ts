/**
 * How much one pull request from the agent may change. Anything outside
 * these bounds needs a ticket for the restricted pipeline, where a person
 * approves. This file is itself a protected path: the agent cannot widen
 * its own limits.
 */

export interface ProtectedPath {
  readonly glob: string;
  readonly reason: string;
}

export interface BlastRadiusPolicy {
  readonly maxChangedFiles: number;
  readonly maxChangedLines: number;
  readonly protectedPaths: readonly ProtectedPath[];
  /** Branches the agent opens PRs from; the check enforces on these. */
  readonly enforcedBranchPrefix: string;
  readonly labels: {
    /** Marks a PR as agent-authored even off the branch prefix. */
    readonly agent: string;
    /** A person's decision that this PR may touch protected paths. */
    readonly restricted: string;
  };
}

export const DEFAULT_POLICY: BlastRadiusPolicy = {
  maxChangedFiles: 30,
  maxChangedLines: 2000,
  protectedPaths: [
    {
      glob: "apps/api/migrations/**",
      reason: "migrations run on every deploy and reverting the PR does not undo them",
    },
    { glob: "packages/*/src/index.ts", reason: "an SDK's public API" },
    { glob: "packages/next/src/{client.tsx,server.ts}", reason: "an SDK's public API" },
    { glob: "packages/*/package.json", reason: "an SDK's exports, version and dependencies" },
    { glob: ".github/**", reason: "the CI gate itself" },
    { glob: "apps/agent/**", reason: "the agent's own code and prompts" },
    { glob: "tooling/gate/**", reason: "the gate that judges the agent" },
    { glob: "AGENTS.md", reason: "the agent's operating manual" },
    { glob: "**/vitest*.config.ts", reason: "coverage ratchets" },
    { glob: "biome.json", reason: "lint rules are part of the gate" },
    { glob: "turbo.json", reason: "task wiring is part of the gate" },
    { glob: "package.json", reason: "root scripts are part of the gate" },
    { glob: "pnpm-lock.yaml", reason: "dependency changes need a person's review" },
    { glob: "pnpm-workspace.yaml", reason: "supply-chain policy" },
    { glob: ".husky/**", reason: "commit hooks are part of the gate" },
    { glob: "Dockerfile", reason: "the production image" },
    { glob: "docker-compose.yml", reason: "the production stack" },
    { glob: "apps/api/src/plugins/auth.ts", reason: "authentication" },
    { glob: "apps/api/src/modules/projects/**", reason: "API keys and tenancy" },
  ],
  enforcedBranchPrefix: "agent/",
  labels: { agent: "agent", restricted: "pipeline:restricted" },
};
