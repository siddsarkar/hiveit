import { describe, expect, it } from "vitest";
import { globToRegExp, matchesAny } from "./glob.ts";

describe("globToRegExp", () => {
  it.each([
    ["apps/api/migrations/**", "apps/api/migrations/postgres/0001_x.sql", true],
    ["apps/api/migrations/**", "apps/api/migrations", false],
    ["packages/*/src/index.ts", "packages/core/src/index.ts", true],
    ["packages/*/src/index.ts", "packages/core/src/nested/index.ts", false],
    ["**/vitest*.config.ts", "vitest.config.ts", true],
    ["**/vitest*.config.ts", "apps/api/vitest.integration.config.ts", true],
    ["**/vitest*.config.ts", "apps/api/vitest.config.tsx", false],
    ["packages/next/src/{client.tsx,server.ts}", "packages/next/src/server.ts", true],
    ["packages/next/src/{client.tsx,server.ts}", "packages/next/src/route.ts", false],
    ["package.json", "package.json", true],
    ["package.json", "apps/api/package.json", false],
    ["a?c", "abc", true],
    ["a?c", "a/c", false],
    ["docs/**", "docs/a/b/c.md", true],
    ["file.{a", "file.{a", true],
  ])("%s against %s -> %s", (glob, path, expected) => {
    expect(globToRegExp(glob).test(path)).toBe(expected);
  });

  it("escapes regexp metacharacters in literal parts", () => {
    expect(globToRegExp("a.b").test("axb")).toBe(false);
    expect(globToRegExp("a+b").test("a+b")).toBe(true);
  });
});

describe("matchesAny", () => {
  it("returns the first matching glob or null", () => {
    expect(matchesAny("AGENTS.md", ["README.md", "AGENTS.md"])).toBe("AGENTS.md");
    expect(matchesAny("src/x.ts", ["docs/**"])).toBeNull();
  });
});
