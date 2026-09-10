import { z } from "zod";
import type { Logger } from "./log.ts";

export interface PullRequestDraft {
  readonly branch: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}

export interface OpenedPullRequest {
  readonly number: number;
  readonly url: string;
}

export interface PullRequests {
  open(draft: PullRequestDraft): Promise<OpenedPullRequest>;
  comment(number: number, body: string): Promise<void>;
}

const pullSchema = z.looseObject({ number: z.number().int(), html_url: z.url() });
const errorSchema = z.looseObject({ message: z.string().optional() });

export interface GitHubPullRequestsOptions {
  readonly token: string;
  /** `owner/name`. */
  readonly repository: string;
  readonly fetch?: typeof fetch;
  readonly apiBase?: string;
}

/**
 * The GitHub REST calls the loop needs, and no more. Reviews are posted as
 * plain comments: GitHub refuses approve and request-changes reviews from
 * the account that opened the PR, and the loop tracks the verdict itself.
 */
export class GitHubPullRequests implements PullRequests {
  private readonly options: GitHubPullRequestsOptions;
  private readonly fetchFn: typeof fetch;
  private readonly apiBase: string;

  constructor(options: GitHubPullRequestsOptions) {
    this.options = options;
    this.fetchFn = options.fetch ?? fetch;
    this.apiBase = (options.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
  }

  async open(draft: PullRequestDraft): Promise<OpenedPullRequest> {
    const created = pullSchema.parse(
      await this.request("POST", `/repos/${this.options.repository}/pulls`, {
        title: draft.title,
        head: draft.branch,
        base: draft.base,
        body: draft.body,
      }),
    );
    if (draft.labels.length > 0) {
      await this.request(
        "POST",
        `/repos/${this.options.repository}/issues/${created.number}/labels`,
        {
          labels: [...draft.labels],
        },
      );
    }
    return { number: created.number, url: created.html_url };
  }

  async comment(number: number, body: string): Promise<void> {
    await this.request("POST", `/repos/${this.options.repository}/issues/${number}/comments`, {
      body,
    });
  }

  private async request(method: "POST", path: string, body: unknown): Promise<unknown> {
    const response = await this.fetchFn(`${this.apiBase}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${this.options.token}`,
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const message = errorSchema.safeParse(parsed);
      throw new Error(
        `GitHub ${method} ${path} failed with ${response.status}: ${message.success ? (message.data.message ?? "") : text.slice(0, 200)}`,
      );
    }
    return parsed;
  }
}

/** Local mode: says what it would have done and hands back a fake number. */
export class PrintingPullRequests implements PullRequests {
  private readonly log: Logger;
  private next = 1;

  constructor(log: Logger) {
    this.log = log;
  }

  async open(draft: PullRequestDraft): Promise<OpenedPullRequest> {
    const number = this.next;
    this.next += 1;
    this.log.info("local mode: would open a pull request", {
      number,
      branch: draft.branch,
      base: draft.base,
      title: draft.title,
      labels: draft.labels,
      body: draft.body,
    });
    return { number, url: `local://pull/${number}` };
  }

  async comment(number: number, body: string): Promise<void> {
    this.log.info("local mode: would comment on the pull request", { number, body });
  }
}
