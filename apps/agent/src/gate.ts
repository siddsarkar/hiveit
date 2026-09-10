import { runProcess } from "./process.ts";
import type { Workspace } from "./workspace.ts";

/**
 * The gate is the same `pnpm check` a person runs, plus the migration
 * linter against the base and the blast-radius policy, executed by the
 * loop rather than trusted from the model's report. The model is told the
 * output of a failed gate and gets another attempt; it never gets to say
 * "tests pass".
 */

export interface GateResult {
  readonly green: boolean;
  /** Combined stdout and stderr of the failing command, or of everything when green. */
  readonly output: string;
  readonly failedCommand: string | null;
  readonly durationMs: number;
}

export interface Gate {
  check(workspace: Workspace): Promise<GateResult>;
}

export interface ShellOutcome {
  readonly output: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
}

export type ShellFn = (command: string, cwd: string, timeoutMs: number) => Promise<ShellOutcome>;

export interface CommandGateOptions {
  /** The commands to run in the workspace, in order; the base ref and branch vary per ticket. */
  readonly commands: (workspace: Workspace) => readonly string[];
  readonly timeoutMs: number;
  readonly shell?: ShellFn;
  readonly now?: () => number;
}

export class CommandGate implements Gate {
  private readonly options: CommandGateOptions;
  private readonly shell: ShellFn;
  private readonly now: () => number;

  constructor(options: CommandGateOptions) {
    this.options = options;
    this.shell = options.shell ?? runInShell;
    this.now = options.now ?? (() => Date.now());
  }

  async check(workspace: Workspace): Promise<GateResult> {
    const started = this.now();
    const transcript: string[] = [];
    for (const command of this.options.commands(workspace)) {
      const outcome = await this.shell(command, workspace.dir, this.options.timeoutMs);
      transcript.push(`$ ${command}\n${outcome.output}`);
      if (outcome.timedOut) {
        transcript.push(`(timed out after ${Math.round(this.options.timeoutMs / 60_000)} minutes)`);
      }
      if (outcome.timedOut || outcome.exitCode !== 0) {
        return {
          green: false,
          output: transcript.join("\n"),
          failedCommand: command,
          durationMs: this.now() - started,
        };
      }
    }
    return {
      green: true,
      output: transcript.join("\n"),
      failedCommand: null,
      durationMs: this.now() - started,
    };
  }
}

/** Commands are operator configuration, not user input, so a shell is the honest interpreter. */
export const runInShell: ShellFn = async (command, cwd, timeoutMs) => {
  const outcome = await runProcess({
    command,
    shell: true,
    cwd,
    env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
    timeoutMs,
  });
  return {
    output: `${outcome.stdout}${outcome.stderr}`,
    exitCode: outcome.exitCode,
    timedOut: outcome.timedOut,
  };
};
