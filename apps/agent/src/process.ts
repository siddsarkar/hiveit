import { type ChildProcess, spawn } from "node:child_process";

/**
 * The one place child processes are started. Both the model runs and the
 * gate commands go through a shell on Windows (`.cmd` shims, `pnpm`), which
 * means a plain `kill()` on timeout would stop the shell and orphan the real
 * work. Timeouts here kill the whole tree and return at once.
 */

export interface ProcessOptions {
  readonly command: string;
  readonly args?: readonly string[];
  /**
   * Run through the platform shell. With `args`, each is quoted for that
   * shell; without, `command` is a complete command line and runs verbatim.
   */
  readonly shell: boolean;
  readonly cwd: string;
  readonly input?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
}

export interface ProcessOutcome {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
}

/** Windows launches through cmd.exe, so each argument is quoted for it. */
export function quoteForCmd(arg: string): string {
  if (arg.length > 0 && !/[\s"()^&|<>%]/.test(arg)) {
    return arg;
  }
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/%/g, "%%")}"`;
}

/** POSIX shells only need quoting for what they would otherwise interpret. */
export function quoteForSh(arg: string): string {
  return /^[A-Za-z0-9_./:=+@%-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
}

export function shellCommandLine(
  command: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string {
  const quote = platform === "win32" ? quoteForCmd : quoteForSh;
  return [command, ...args].map(quote).join(" ");
}

/** Stops a process and everything it started. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined) {
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }
  try {
    // Started detached, the child leads its own process group.
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function commandLine(options: ProcessOptions): string {
  return options.args === undefined
    ? options.command
    : shellCommandLine(options.command, options.args);
}

export function runProcess(options: ProcessOptions): Promise<ProcessOutcome> {
  return new Promise((resolve) => {
    const windows = process.platform === "win32";
    const child = options.shell
      ? spawn(commandLine(options), {
          cwd: options.cwd,
          env: options.env ?? process.env,
          shell: true,
          windowsHide: true,
          detached: !windows,
          stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        })
      : spawn(options.command, [...(options.args ?? [])], {
          cwd: options.cwd,
          env: options.env ?? process.env,
          windowsHide: true,
          detached: !windows,
          stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        });

    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (outcome: ProcessOutcome): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(outcome);
      }
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish({ stdout, stderr, exitCode: null, timedOut: true });
    }, options.timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({
        stdout,
        stderr: `${stderr}\n${error.message}`.trim(),
        exitCode: null,
        timedOut: false,
      });
    });
    child.on("close", (code) => {
      finish({ stdout, stderr, exitCode: code, timedOut: false });
    });
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    }
  });
}
