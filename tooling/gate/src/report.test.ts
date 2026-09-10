import { describe, expect, it } from "vitest";
import { checkBlastRadius } from "./blast-radius/check.ts";
import { DEFAULT_POLICY } from "./blast-radius/policy.ts";
import type { Finding } from "./migrations/lint.ts";
import { formatBlastRadius, formatFindings } from "./report.ts";

const findings: Finding[] = [
  { file: "0004_x.sql", line: 3, rule: "drop-table", category: "contract", message: "drops" },
  { file: "0005_y.sql", rule: "naming", category: "error", message: "bad name" },
];

describe("formatFindings", () => {
  it("prints one line per finding, with GitHub annotations when asked", () => {
    const plain = formatFindings(findings, "apps/api/migrations/postgres", { annotations: false });
    expect(plain).toEqual([
      "  apps/api/migrations/postgres/0004_x.sql:3  [drop-table] drops",
      "  apps/api/migrations/postgres/0005_y.sql  [naming] bad name",
    ]);

    const annotated = formatFindings(findings, "dir", { annotations: true });
    expect(annotated).toContain(
      "::error file=dir/0004_x.sql,line=3,title=migration drop-table::drops",
    );
    expect(annotated).toContain("::error file=dir/0005_y.sql,title=migration naming::bad name");
  });
});

describe("formatBlastRadius", () => {
  const changes = [{ path: "AGENTS.md", added: 3, deleted: 1 }];

  it("explains an enforced failure with error annotations", () => {
    const result = checkBlastRadius(changes, { branch: "agent/1", labels: [] }, DEFAULT_POLICY);
    const lines = formatBlastRadius(result, { annotations: true });
    expect(lines[0]).toBe("blast radius: 1 files, 4 lines changed; enforced (agent PR)");
    expect(lines).toContainEqual(
      expect.stringContaining("protected: AGENTS.md is protected (AGENTS.md)"),
    );
    expect(lines).toContainEqual(
      expect.stringMatching(/^::error file=AGENTS\.md,title=protected path::/),
    );
    expect(lines).toContainEqual(expect.stringContaining("violation: touches 1 protected path(s)"));
    expect(lines.at(-1)).toBe("verdict: fail");
  });

  it("downgrades to notices for humans and for the restricted label", () => {
    const human = checkBlastRadius(changes, { branch: "feat/1", labels: [] }, DEFAULT_POLICY);
    const humanLines = formatBlastRadius(human, { annotations: true });
    expect(humanLines).toContainEqual(expect.stringMatching(/^::notice file=AGENTS\.md/));
    expect(humanLines).toContainEqual(expect.stringContaining("would violate:"));
    expect(humanLines.at(-1)).toBe("verdict: report");

    const restricted = checkBlastRadius(
      changes,
      { branch: "agent/1", labels: ["pipeline:restricted"] },
      DEFAULT_POLICY,
    );
    const restrictedLines = formatBlastRadius(restricted, { annotations: false });
    expect(restrictedLines).toContainEqual(
      expect.stringContaining("allowed: AGENTS.md is protected"),
    );
    expect(restrictedLines.at(-1)).toBe("verdict: pass");
  });
});
