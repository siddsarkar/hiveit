import { type Logger, type LoggerOptions, pino } from "pino";
import type { Config } from "../config.ts";

export type { Logger };

export function createLogger(config: Config): Logger {
  const options: LoggerOptions = {
    level: config.server.logLevel,
    // API keys and the admin token travel in this header; never log them.
    redact: { paths: ["req.headers.authorization"], censor: "[redacted]" },
  };
  if (config.server.prettyLogs) {
    // pino-pretty is a devDependency; production images log JSON lines.
    options.transport = { target: "pino-pretty", options: { colorize: true } };
  }
  return pino(options);
}
