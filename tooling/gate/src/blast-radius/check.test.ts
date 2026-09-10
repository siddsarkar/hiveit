import { describe, expect, it } from "vitest";
import { checkBlastRadius, type FileChange, isAgentPullRequest } from "./check.ts";
import { type BlastRadiusPolicy, DEFAULT_POLICY } from "./policy.ts";

const change = (path: string, added = 10, deleted = 0): FileChange => ({ path, added, deleted });
const agent = { branch: "agent/42-thing", labels: [] as string[] };
const human = { branch: "feat/thing", labels: [] as string[] };

describe("isAgentPullRequest", () => {
  it("recognises the branch prefix or the agent label", () => {
    expect(isAgentPullRequest(agent, DEFAULT_POLICY)).toBe(true);
    expect(isAgentPullRequest({ branch: "x", labels: ["agent"] }, DEFAULT_POLICY)).toBe(true);
    expect(isAgentPullRequest(human, DEFAULT_POLICY)).toBe(false);
  });
});

describe("checkBlastRadius", () => {
  it("passes an ordinary agent change", () => {
    const result = checkBlastRadius(
      [change("apps/api/src/modules/query/insights/compile.ts"), change("apps/api/src/x.test.ts")],
      agent,
      DEFAULT_POLICY,
    );
    expect(result).toMatchObject({
      enforced: true,
      verdict: "pass",
      files: 2,
      lines: 20,
      violations: [],
    });
  });

  it("fails an agent PR that touches a protected path, naming the reason", () => {
    const result = checkBlastRadius(
      [change("apps/api/migrations/postgres/0004_x.sql"), change("apps/api/src/y.ts")],
      agent,
      DEFAULT_POLICY,
    );
    expect(result.verdict).toBe("fail");
    expect(result.protectedTouches).toEqual([
      expect.objectContaining({
        path: "apps/api/migrations/postgres/0004_x.sql",
        glob: "apps/api/migrations/**",
      }),
    ]);
    expect(result.violations.map((violation) => violation.kind)).toEqual(["protected-path"]);
    expect(result.violations[0]?.message).toContain("pipeline:restricted");
  });

  it("lets the restricted label through protected paths but never the size caps", () => {
    const restricted = { ...agent, labels: ["pipeline:restricted"] };
    const small = checkBlastRadius(
      [change(".github/workflows/ci.yml")],
      restricted,
      DEFAULT_POLICY,
    );
    expect(small.verdict).toBe("pass");
    expect(small.protectedAllowed).toBe(true);
    expect(small.protectedTouches).toHaveLength(1);

    const big = checkBlastRadius(
      Array.from({ length: DEFAULT_POLICY.maxChangedFiles + 1 }, (_, index) =>
        change(`src/file${index}.ts`),
      ),
      restricted,
      DEFAULT_POLICY,
    );
    expect(big.verdict).toBe("fail");
    expect(big.violations.map((violation) => violation.kind)).toEqual(["too-many-files"]);
  });

  it("caps total changed lines, counting deletions", () => {
    const result = checkBlastRadius([change("src/a.ts", 1500, 600)], agent, DEFAULT_POLICY);
    expect(result.lines).toBe(2100);
    expect(result.violations.map((violation) => violation.kind)).toEqual(["too-many-lines"]);
  });

  it("only reports for a human PR, even when everything is out of bounds", () => {
    const result = checkBlastRadius(
      [change("AGENTS.md", 5000), change("pnpm-lock.yaml")],
      human,
      DEFAULT_POLICY,
    );
    expect(result.enforced).toBe(false);
    expect(result.verdict).toBe("report");
    expect(result.violations).toHaveLength(2);
  });

  it("protects every path the policy lists and nothing next to them", () => {
    const protectedPaths = [
      "apps/api/migrations/clickhouse/0003_x.sql",
      "packages/core/src/index.ts",
      "packages/next/src/client.tsx",
      "packages/browser/package.json",
      ".github/workflows/agent.yml",
      "apps/agent/prompts/author.md",
      "tooling/gate/src/blast-radius/policy.ts",
      "AGENTS.md",
      "apps/dashboard/vitest.config.ts",
      "packages/browser/vitest.bundle.config.ts",
      "biome.json",
      "turbo.json",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      ".husky/pre-commit",
      "Dockerfile",
      "docker-compose.yml",
      "apps/api/src/plugins/auth.ts",
      "apps/api/src/modules/projects/service.ts",
    ];
    for (const path of protectedPaths) {
      expect(checkBlastRadius([change(path)], agent, DEFAULT_POLICY).verdict, path).toBe("fail");
    }
    for (const path of [
      "packages/core/src/batcher.ts",
      "packages/next/src/route.ts",
      "apps/api/package.json",
      "apps/api/src/plugins/rate-limit.ts",
      "apps/dashboard/src/app/page.tsx",
      "README.md",
    ]) {
      expect(checkBlastRadius([change(path)], agent, DEFAULT_POLICY).verdict, path).toBe("pass");
    }
  });

  it("uses the policy it is given", () => {
    const policy: BlastRadiusPolicy = {
      ...DEFAULT_POLICY,
      maxChangedFiles: 1,
      protectedPaths: [],
      enforcedBranchPrefix: "bot/",
    };
    expect(
      checkBlastRadius([change("a"), change("b")], { branch: "bot/x", labels: [] }, policy).verdict,
    ).toBe("fail");
    expect(
      checkBlastRadius([change("AGENTS.md")], { branch: "bot/x", labels: [] }, policy).verdict,
    ).toBe("pass");
  });
});
