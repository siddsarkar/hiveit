import { describe, expect, it } from "vitest";
import {
  AUTHOR_DISALLOWED_TOOLS,
  agentGitIdentity,
  buildClaudeArgs,
  ClaudeCodeRunner,
  parseClaudeResult,
  type RunRequest,
  type SpawnFn,
} from "./runner.ts";

const request: RunRequest = {
  cwd: "/work",
  prompt: "do the thing",
  maxTurns: 40,
  maxBudgetUsd: 3.5,
  readOnly: false,
};

const resultJson = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: "done",
    total_cost_usd: 0.42,
    num_turns: 7,
    session_id: "s-1",
    duration_ms: 1000,
    ...overrides,
  });

describe("buildClaudeArgs", () => {
  it("gives the author a budget, a turn cap, edits, and no way out to the network", () => {
    const args = buildClaudeArgs(request, "sonnet");
    expect(args.slice(0, 9)).toEqual([
      "-p",
      "--output-format",
      "json",
      "--max-turns",
      "40",
      "--max-budget-usd",
      "3.50",
      "--no-session-persistence",
      "--model",
    ]);
    expect(args).toContain("--dangerously-skip-permissions");
    for (const tool of AUTHOR_DISALLOWED_TOOLS) {
      expect(args).toContain(tool);
    }
    expect(args).not.toContain("--json-schema");
  });

  it("gives the reviewer read-only tools and a structured answer", () => {
    const args = buildClaudeArgs(
      { ...request, readOnly: true, jsonSchema: { type: "object" } },
      null,
    );
    expect(args).toContain("--tools");
    expect(args).toContain("Read,Grep,Glob,Bash");
    // The first local run showed Read denied under dontAsk: the read tools must be allowed by name.
    const allowed = args.slice(
      args.indexOf("--allowedTools") + 1,
      args.indexOf("--permission-mode"),
    );
    expect(allowed).toEqual(expect.arrayContaining(["Read", "Grep", "Glob", "Bash(git diff:*)"]));
    expect(allowed).not.toContain("Edit");
    expect(args).toContain("dontAsk");
    expect(args).not.toContain("--dangerously-skip-permissions");
    expect(args).not.toContain("--model");
    expect(args.at(-2)).toBe("--json-schema");
    expect(args.at(-1)).toBe('{"type":"object"}');
  });
});

describe("parseClaudeResult", () => {
  it("reads the result object out of stdout", () => {
    const parsed = parseClaudeResult(`some noise\n${resultJson()}\n`);
    expect(parsed).toEqual({
      ok: true,
      output: "done",
      structured: null,
      costUsd: 0.42,
      turns: 7,
      sessionId: "s-1",
      error: null,
    });
  });

  it("carries the structured answer and the model's own error", () => {
    expect(
      parseClaudeResult(resultJson({ structured_output: { verdict: "approve" } })).structured,
    ).toEqual({
      verdict: "approve",
    });
    const failed = parseClaudeResult(resultJson({ is_error: true, result: "Not logged in" }));
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe("Not logged in");
    expect(failed.costUsd).toBe(0.42);
  });

  it("fails without crashing on anything else", () => {
    expect(parseClaudeResult("").error).toMatch(/no JSON/);
    expect(parseClaudeResult("{not json}").error).toMatch(/not valid JSON/);
    expect(parseClaudeResult('{"type":"other"}').error).toMatch(/unexpected shape/);
  });
});

describe("ClaudeCodeRunner", () => {
  function runnerWith(
    outcome: Partial<Awaited<ReturnType<SpawnFn>>>,
    calls: Parameters<SpawnFn>[] = [],
  ) {
    const spawn: SpawnFn = async (...args) => {
      calls.push(args);
      return { stdout: "", stderr: "", exitCode: 0, timedOut: false, ...outcome };
    };
    return new ClaudeCodeRunner({ bin: "claude", model: null, timeoutMs: 1000, spawn });
  }

  it("feeds the prompt on stdin, runs in the workspace, and parses the result", async () => {
    const calls: Parameters<SpawnFn>[] = [];
    const result = await runnerWith({ stdout: resultJson() }, calls).run(request);
    expect(result.ok).toBe(true);
    expect(calls[0]?.[0]).toBe("claude");
    expect(calls[0]?.[2]).toEqual({ cwd: "/work", input: "do the thing", timeoutMs: 1000 });
  });

  it("hands the runs their own git identity", async () => {
    const calls: Parameters<SpawnFn>[] = [];
    const spawn: SpawnFn = async (...args) => {
      calls.push(args);
      return { stdout: resultJson(), stderr: "", exitCode: 0, timedOut: false };
    };
    const env = agentGitIdentity("hiveit agent", "agent@hiveit.local");
    await new ClaudeCodeRunner({ bin: "claude", model: null, timeoutMs: 1000, env, spawn }).run(
      request,
    );
    expect(calls[0]?.[2].env).toEqual({
      GIT_AUTHOR_NAME: "hiveit agent",
      GIT_AUTHOR_EMAIL: "agent@hiveit.local",
      GIT_COMMITTER_NAME: "hiveit agent",
      GIT_COMMITTER_EMAIL: "agent@hiveit.local",
    });
  });

  it("reports a timeout and a crash with stderr", async () => {
    expect((await runnerWith({ timedOut: true }).run(request)).error).toMatch(/exceeded/);
    const crashed = await runnerWith({ stdout: "", stderr: "boom", exitCode: 1 }).run(request);
    expect(crashed.ok).toBe(false);
    expect(crashed.error).toContain("stderr: boom");
  });
});
