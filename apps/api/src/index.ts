import { fileURLToPath } from "node:url";
import { buildApp } from "./app.ts";
import { createDependencies } from "./composition.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { runAllMigrations } from "./infra/migrations/run.ts";
import { createLogger } from "./observability/logger.ts";

const SHUTDOWN_TIMEOUT_MS = 15_000;

function loadConfigOrExit() {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const config = loadConfigOrExit();
const logger = createLogger(config);
const composition = createDependencies(config, logger);

// `../migrations` resolves to apps/api/migrations both from src/ (dev) and dist/ (build).
const migrationsDir = fileURLToPath(new URL("../migrations", import.meta.url));

try {
  await runAllMigrations({
    config,
    postgresPool: composition.infra.postgresPool,
    clickhouseClient: composition.infra.clickhouseClient,
    logger,
    migrationsDir,
  });
} catch (error) {
  logger.fatal({ err: error }, "database migration failed");
  await composition.close();
  process.exit(1);
}

const app = await buildApp({ config, deps: composition.deps, logger });
app.addHook("onClose", () => composition.close());

let shuttingDown = false;
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  const deadline = setTimeout(() => {
    logger.error("shutdown timed out; exiting");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  deadline.unref();
  app
    .close()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      logger.error({ err: error }, "shutdown failed");
      process.exit(1);
    });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled promise rejection");
  process.exit(1);
});

try {
  await app.listen({ host: config.server.host, port: config.server.port });
} catch (error) {
  logger.fatal({ err: error }, "failed to start server");
  process.exit(1);
}

composition.jobs.start();
