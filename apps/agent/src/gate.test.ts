import { describe, expect, it } from "vitest";
import { CommandGate, runInShell, type ShellFn } from "./gate.ts";
import type { Workspace } from "./workspace.ts";

const workspace: Workspace = { dir: process.cwd(), branch: "agent/x", baseRef: "origin/main" };

describe("CommandGate", () => {
  it("runs the commands in order and stops at the first failure", async () => {
    const ran: string[] = [];
    const shell: ShellFn = async (command) => {
      ran.push(command);
      return { output: `out of ${command}`, exitCode: command === "two" ? 1 : 0, timedOut: false };
    };
    const gate = new CommandGate({
      commands: (ws) => ["one", "two", `three ${ws.branch}`],
      timeoutMs: 1000,
      shell,
      now: () => 0,
    });
    const result = await gate.check(workspace);
    expect(ran).toEqual(["one", "two"]);
    expect(result.green).toBe(false);
    expect(result.failedCommand).toBe("two");
    expect(result.output).toContain("$ one\nout of one");
    expect(result.output).toContain("$ two\nout of two");
  });

  it("is green when every command passes and reports a timeout", async () => {
    const green = new CommandGate({
      commands: () => ["a"],
      timeoutMs: 1000,
      shell: async () => ({ output: "", exitCode: 0, timedOut: false }),
    });
    expect((await green.check(workspace)).green).toBe(true);

    const slow = new CommandGate({
      commands: () => ["a"],
      timeoutMs: 120_000,
      shell: async () => ({ output: "", exitCode: null, timedOut: true }),
    });
    const result = await slow.check(workspace);
    expect(result.green).toBe(false);
    expect(result.output).toContain("timed out after 2 minutes");
  });
});

describe("runInShell", () => {
  it("captures output and the exit code of a real command", async () => {
    const ok = await runInShell('node -e "console.log(1+1)"', process.cwd(), 30_000);
    expect(ok.exitCode).toBe(0);
    expect(ok.output.trim()).toBe("2");
    const failed = await runInShell(
      'node -e "console.error(7); process.exit(3)"',
      process.cwd(),
      30_000,
    );
    expect(failed.exitCode).toBe(3);
    expect(failed.output.trim()).toBe("7");
  });

  it("stops a command that runs too long", async () => {
    const result = await runInShell('node -e "setTimeout(() => {}, 60000)"', process.cwd(), 200);
    expect(result.timedOut).toBe(true);
  });
});
