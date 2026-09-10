import { describe, expect, it } from "vitest";
import { AgentConfigError, loadAgentConfig } from "./config.ts";

describe("loadAgentConfig", () => {
  it("defaults to dry-run with file tickets and conservative limits", () => {
    const config = loadAgentConfig(
      { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "acme/hiveit" },
      "/repo",
    );
    expect(config.mode).toBe("dry-run");
    expect(config.paused).toBe(false);
    expect(config.tickets).toEqual({ kind: "file", dir: "tickets" });
    expect(config.github).toEqual({ token: "t", repository: "acme/hiveit" });
    expect(config.repo).toEqual({
      dir: "/repo",
      baseBranch: "main",
      remote: "origin",
      worktreesDir: null,
    });
    expect(config.limits).toEqual({
      maxAttempts: 3,
      maxReviewRounds: 2,
      maxTicketsPerTick: 1,
      costCapTicketUsd: 10,
      costCapDayUsd: 50,
    });
    expect(config.runner.timeoutMs).toBe(45 * 60_000);
    expect(config.gate.checkCommand).toBe("pnpm check");
    expect(config.digest.slackWebhookUrl).toBeNull();
  });

  it("needs no GitHub credentials in local mode", () => {
    const config = loadAgentConfig({ HIVEIT_AGENT_MODE: "local" }, "/repo");
    expect(config.mode).toBe("local");
    expect(config.github).toBeNull();
  });

  it("requires GitHub credentials to open pull requests", () => {
    expect(() => loadAgentConfig({}, "/repo")).toThrow(AgentConfigError);
    expect(() => loadAgentConfig({}, "/repo")).toThrow(/GITHUB_TOKEN/);
    expect(() =>
      loadAgentConfig({ GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "nope" }, "/repo"),
    ).toThrow(/owner\/name/);
  });

  it("requires Notion credentials for the notion ticket source", () => {
    expect(() =>
      loadAgentConfig({ HIVEIT_AGENT_MODE: "local", HIVEIT_AGENT_TICKETS: "notion" }, "/repo"),
    ).toThrow(/NOTION_DATA_SOURCE_ID/);
    const config = loadAgentConfig(
      {
        HIVEIT_AGENT_MODE: "local",
        HIVEIT_AGENT_TICKETS: "notion",
        NOTION_TOKEN: "secret",
        NOTION_DATA_SOURCE_ID: "ds",
      },
      "/repo",
    );
    expect(config.tickets).toEqual({ kind: "notion", token: "secret", dataSourceId: "ds" });
  });

  it("reads the kill switch and coerces numbers", () => {
    const config = loadAgentConfig(
      {
        HIVEIT_AGENT_MODE: "local",
        HIVEIT_AGENT_PAUSED: "true",
        HIVEIT_AGENT_MAX_ATTEMPTS: "5",
        HIVEIT_AGENT_MAX_REVIEW_ROUNDS: "0",
        HIVEIT_AGENT_COST_CAP_TICKET_USD: "2.5",
        HIVEIT_AGENT_RUN_TIMEOUT_MINUTES: "10",
        HIVEIT_AGENT_REPO_DIR: "/elsewhere",
        HIVEIT_AGENT_MODEL: "sonnet",
        SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/x",
      },
      "/repo",
    );
    expect(config.paused).toBe(true);
    expect(config.limits.maxAttempts).toBe(5);
    expect(config.limits.maxReviewRounds).toBe(0);
    expect(config.limits.costCapTicketUsd).toBe(2.5);
    expect(config.runner.timeoutMs).toBe(600_000);
    expect(config.runner.model).toBe("sonnet");
    expect(config.repo.dir).toBe("/elsewhere");
    expect(config.digest.slackWebhookUrl).toBe("https://hooks.slack.com/services/x");
  });

  it("names invalid variables without echoing their values", () => {
    let message = "";
    try {
      loadAgentConfig(
        { HIVEIT_AGENT_MODE: "local", NOTION_TOKEN: "", HIVEIT_AGENT_MAX_ATTEMPTS: "99" },
        "/repo",
      );
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("HIVEIT_AGENT_MAX_ATTEMPTS");
    expect(message).not.toContain("99");
  });
});
