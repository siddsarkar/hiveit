import { describe, expect, it } from "vitest";
import { createLogger, recordingLogger, silentLogger } from "./log.ts";

describe("createLogger", () => {
  it("writes one JSON line per event with a timestamp and level", () => {
    const lines: string[] = [];
    const log = createLogger(
      (line) => lines.push(line),
      () => new Date("2026-09-10T12:00:00.000Z"),
    );
    log.info("hello", { ticket: "T-1" });
    log.warn("careful");
    log.error("bad", { error: "boom" });
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { time: "2026-09-10T12:00:00.000Z", level: "info", message: "hello", ticket: "T-1" },
      { time: "2026-09-10T12:00:00.000Z", level: "warn", message: "careful" },
      { time: "2026-09-10T12:00:00.000Z", level: "error", message: "bad", error: "boom" },
    ]);
  });

  it("has a silent and a recording variant for tests", () => {
    expect(() => silentLogger.info("x")).not.toThrow();
    const recording = recordingLogger();
    recording.warn("w", { a: 1 });
    expect(recording.lines).toEqual([{ level: "warn", message: "w", fields: { a: 1 } }]);
  });
});
