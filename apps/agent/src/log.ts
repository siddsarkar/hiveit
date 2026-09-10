/**
 * One JSON line per event on stderr, so a scheduled run's output is both
 * readable in the job log and greppable afterwards. Small enough that a
 * logging library would be a dependency for nothing.
 */

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

export function createLogger(
  write: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
  now: () => Date = () => new Date(),
): Logger {
  const emit = (level: "info" | "warn" | "error", message: string, fields?: LogFields): void => {
    write(JSON.stringify({ time: now().toISOString(), level, message, ...fields }));
  };
  return {
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
  };
}

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };

/** Collects log lines in memory, for tests that assert on what was reported. */
export function recordingLogger(): Logger & {
  readonly lines: Array<{ level: string; message: string; fields: LogFields }>;
} {
  const lines: Array<{ level: string; message: string; fields: LogFields }> = [];
  const push =
    (level: string) =>
    (message: string, fields: LogFields = {}) => {
      lines.push({ level, message, fields });
    };
  return { lines, info: push("info"), warn: push("warn"), error: push("error") };
}
