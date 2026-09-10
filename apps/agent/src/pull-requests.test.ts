import { describe, expect, it } from "vitest";
import { recordingLogger } from "./log.ts";
import { GitHubPullRequests, PrintingPullRequests } from "./pull-requests.ts";

interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

function fakeGitHub(responses: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body ?? "null")),
    });
    const next = responses.shift() ?? { status: 500, body: { message: "no more responses" } };
    return new Response(JSON.stringify(next.body), { status: next.status });
  };
  return { calls, fetchFn };
}

describe("GitHubPullRequests", () => {
  it("opens the PR, labels it, and comments, with the token only in the header", async () => {
    const github = fakeGitHub([
      { status: 201, body: { number: 7, html_url: "https://github.com/acme/hiveit/pull/7" } },
      { status: 200, body: [] },
      { status: 201, body: { id: 1 } },
    ]);
    const prs = new GitHubPullRequests({
      token: "ghp_secret",
      repository: "acme/hiveit",
      fetch: github.fetchFn,
    });
    const opened = await prs.open({
      branch: "agent/t-1",
      base: "main",
      title: "T-1: thing",
      body: "body",
      labels: ["agent"],
    });
    await prs.comment(opened.number, "hello");

    expect(opened).toEqual({ number: 7, url: "https://github.com/acme/hiveit/pull/7" });
    expect(github.calls.map((call) => [call.method, call.url])).toEqual([
      ["POST", "https://api.github.com/repos/acme/hiveit/pulls"],
      ["POST", "https://api.github.com/repos/acme/hiveit/issues/7/labels"],
      ["POST", "https://api.github.com/repos/acme/hiveit/issues/7/comments"],
    ]);
    expect(github.calls[0]?.body).toEqual({
      title: "T-1: thing",
      head: "agent/t-1",
      base: "main",
      body: "body",
    });
    expect(github.calls[0]?.headers.authorization).toBe("Bearer ghp_secret");
    expect(github.calls[1]?.body).toEqual({ labels: ["agent"] });
    expect(github.calls[2]?.body).toEqual({ body: "hello" });
    expect(JSON.stringify(github.calls.map((call) => call.body))).not.toContain("ghp_secret");
  });

  it("skips the label call when there are no labels and surfaces API errors", async () => {
    const github = fakeGitHub([
      { status: 201, body: { number: 8, html_url: "https://github.com/acme/hiveit/pull/8" } },
      { status: 422, body: { message: "Validation Failed" } },
    ]);
    const prs = new GitHubPullRequests({
      token: "t",
      repository: "acme/hiveit",
      fetch: github.fetchFn,
    });
    await prs.open({ branch: "b", base: "main", title: "t", body: "", labels: [] });
    expect(github.calls).toHaveLength(1);
    await expect(prs.comment(8, "x")).rejects.toThrow(/422: Validation Failed/);
  });
});

describe("PrintingPullRequests", () => {
  it("logs instead of calling anything", async () => {
    const log = recordingLogger();
    const prs = new PrintingPullRequests(log);
    const opened = await prs.open({
      branch: "b",
      base: "main",
      title: "t",
      body: "body",
      labels: ["agent"],
    });
    await prs.comment(opened.number, "c");
    expect(opened).toEqual({ number: 1, url: "local://pull/1" });
    expect(log.lines.map((line) => line.message)).toEqual([
      "local mode: would open a pull request",
      "local mode: would comment on the pull request",
    ]);
  });
});
