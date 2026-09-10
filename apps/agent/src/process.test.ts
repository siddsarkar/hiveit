import { describe, expect, it } from "vitest";
import { quoteForCmd, quoteForSh, runProcess, shellCommandLine } from "./process.ts";

const node = process.execPath;

describe("runProcess", () => {
  it("captures stdout, stderr and the exit code without a shell", async () => {
    const outcome = await runProcess({
      command: node,
      args: ["-e", "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)"],
      shell: false,
      cwd: process.cwd(),
      timeoutMs: 30_000,
    });
    expect(outcome).toEqual({ stdout: "out", stderr: "err", exitCode: 3, timedOut: false });
  });

  it("feeds stdin and runs through the shell", async () => {
    const outcome = await runProcess({
      command: node,
      args: [
        "-e",
        "process.stdin.on('data', (d) => process.stdout.write(String(d).toUpperCase()))",
      ],
      shell: true,
      cwd: process.cwd(),
      input: "hello",
      timeoutMs: 30_000,
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toBe("HELLO");
  });

  it("kills the whole tree on timeout and returns at once", async () => {
    const started = Date.now();
    const outcome = await runProcess({
      command: node,
      // A parent that spawns a child which keeps the pipes open: killing only the shell would hang.
      args: [
        "-e",
        "require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); setInterval(() => {}, 1000)",
      ],
      shell: true,
      cwd: process.cwd(),
      timeoutMs: 300,
    });
    expect(outcome.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("reports a command that cannot start", async () => {
    const outcome = await runProcess({
      command: "definitely-not-a-real-binary-xyz",
      shell: false,
      cwd: process.cwd(),
      timeoutMs: 5000,
    });
    expect(outcome.exitCode).not.toBe(0);
    expect(outcome.timedOut).toBe(false);
  });
});

describe("quoting", () => {
  it("quotes only what cmd.exe would mangle", () => {
    expect(quoteForCmd("--max-turns")).toBe("--max-turns");
    expect(quoteForCmd("Bash(git diff:*)")).toBe('"Bash(git diff:*)"');
    expect(quoteForCmd('{"a":"b"}')).toBe('"{\\"a\\":\\"b\\"}"');
    expect(quoteForCmd("100%")).toBe('"100%%"');
    expect(quoteForCmd("")).toBe('""');
  });

  it("quotes only what sh would interpret", () => {
    expect(quoteForSh("--max-turns")).toBe("--max-turns");
    expect(quoteForSh("Bash(git diff:*)")).toBe("'Bash(git diff:*)'");
    expect(quoteForSh("it's")).toBe("'it'\\''s'");
  });

  it("builds a command line for the current platform, and for each platform on request", () => {
    const line = shellCommandLine("claude", ["-p", "--model", "a b"]);
    expect(line.startsWith("claude -p --model ")).toBe(true);
    expect(line).toMatch(/["']a b["']$/);
    expect(shellCommandLine("claude", ["a b"], "win32")).toBe('claude "a b"');
    expect(shellCommandLine("claude", ["a b"], "linux")).toBe("claude 'a b'");
  });
});
