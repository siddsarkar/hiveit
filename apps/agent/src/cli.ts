#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createLoopDeps } from "./composition.ts";
import { type AgentConfig, AgentConfigError, loadAgentConfig } from "./config.ts";
import { postToSlack, renderDigest, summarizeLedger } from "./digest.ts";
import { FileLedger } from "./ledger.ts";
import { createLogger } from "./log.ts";
import { tick } from "./loop.ts";
import { validateTicket } from "./ticket.ts";
import { ticketFromFile } from "./tickets/file-source.ts";

/**
 * hiveit-agent tick               run one tick: up to N Ready tickets, then exit
 * hiveit-agent digest [--hours N] render (and post to Slack when configured) the last N hours
 * hiveit-agent validate <file>    check a ticket file the way the loop would
 *
 * The loop is a short-lived process by design: schedule `tick` (cron, a
 * GitHub Actions schedule) and the kill switch takes effect on the next run.
 */

const USAGE = "usage: hiveit-agent tick | digest [--hours N] | validate <ticket.md>";

const log = createLogger();

function loadConfig(): AgentConfig {
  try {
    return loadAgentConfig(process.env, process.cwd());
  } catch (error) {
    if (error instanceof AgentConfigError) {
      console.error(error.message);
      process.exit(2);
    }
    throw error;
  }
}

function option(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? undefined : argv[index + 1];
}

async function runTick(): Promise<number> {
  const config = loadConfig();
  const deps = await createLoopDeps(config, log);
  const result = await tick(deps);
  console.log(
    JSON.stringify(
      {
        mode: config.mode,
        paused: result.paused,
        dailyCapReached: result.dailyCapReached,
        outcomes: result.outcomes.map((outcome) => ({
          ticket: outcome.ticket.key,
          outcome: outcome.outcome,
          pullRequest: outcome.pullRequest?.url ?? null,
          costUsd: Number(outcome.costUsd.toFixed(4)),
          reason: outcome.reason.split("\n")[0],
        })),
      },
      null,
      2,
    ),
  );
  return 0;
}

async function runDigest(argv: readonly string[]): Promise<number> {
  const config = loadConfig();
  const hours = Number(option(argv, "hours") ?? "24");
  const until = new Date();
  const since = new Date(until.getTime() - hours * 3_600_000);
  const ledger = new FileLedger(join(config.repo.dir, config.stateDir, "ledger.jsonl"));
  const summary = summarizeLedger(await ledger.entriesSince(since), since, until);
  const text = renderDigest(summary);
  console.log(text);
  if (config.digest.slackWebhookUrl !== null) {
    await postToSlack(config.digest.slackWebhookUrl, text);
    log.info("digest posted to Slack");
  }
  return 0;
}

async function runValidate(path: string | undefined): Promise<number> {
  if (path === undefined) {
    console.error("usage: hiveit-agent validate <ticket.md>");
    return 2;
  }
  const ticket = ticketFromFile(path, await readFile(path, "utf8"));
  const problems = validateTicket(ticket);
  if (problems.length === 0) {
    console.log(`${ticket.key}: ready for the agent`);
    return 0;
  }
  console.log(`${ticket.key}: not ready`);
  for (const problem of problems) {
    console.log(`  - [${problem.code}] ${problem.message}`);
  }
  return 1;
}

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case "tick":
      return runTick();
    case "digest":
      return runDigest(rest);
    case "validate":
      return runValidate(rest[0]);
    default:
      console.error(USAGE);
      return 2;
  }
}

process.exit(await main(process.argv.slice(2)));
