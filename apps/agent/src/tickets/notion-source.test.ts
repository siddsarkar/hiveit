import { describe, expect, it } from "vitest";
import {
  blockToMarkdown,
  NOTION_VERSION,
  NotionTicketSource,
  priorityOf,
} from "./notion-source.ts";

interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

const page = (id: string, priority: unknown, title = "Add a byte formatter") => ({
  id,
  url: `https://notion.so/${id}`,
  properties: {
    Name: { type: "title", title: [{ plain_text: title }] },
    Status: { type: "status", status: { name: "Ready" } },
    Priority: priority,
    Tags: { type: "multi_select", multi_select: [{ name: "dashboard" }] },
  },
});

const blocks = [
  { type: "paragraph", paragraph: { rich_text: [{ plain_text: "Body text." }] } },
  { type: "heading_2", heading_2: { rich_text: [{ plain_text: "Acceptance criteria" }] } },
  {
    type: "bulleted_list_item",
    bulleted_list_item: { rich_text: [{ plain_text: "one two three four" }] },
  },
  { type: "to_do", to_do: { rich_text: [{ plain_text: "five six seven eight" }], checked: true } },
  { type: "numbered_list_item", numbered_list_item: { rich_text: [{ plain_text: "nine" }] } },
  { type: "code", code: { rich_text: [{ plain_text: "x = 1" }] } },
  { type: "divider", divider: {} },
];

function fakeNotion(responses: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: init?.headers as Record<string, string>,
      body: init?.body === undefined ? null : JSON.parse(String(init.body)),
    });
    const next = responses.shift() ?? { status: 500, body: { message: "no more responses" } };
    return new Response(JSON.stringify(next.body), { status: next.status });
  };
  return { calls, fetchFn };
}

describe("mapping", () => {
  it("reads priorities from P-selects or numbers", () => {
    expect(priorityOf(page("a", { type: "select", select: { name: "P1" } }) as never)).toBe(1);
    expect(priorityOf(page("a", { type: "number", number: 0 }) as never)).toBe(0);
    expect(priorityOf(page("a", { type: "select", select: null }) as never)).toBe(3);
  });

  it("turns blocks into the Markdown the ticket parser expects", () => {
    expect(blocks.map(blockToMarkdown)).toEqual([
      "Body text.",
      "## Acceptance criteria",
      "- one two three four",
      "- [x] five six seven eight",
      "1. nine",
      "```\nx = 1\n```",
      "",
    ]);
    expect(blockToMarkdown({ nonsense: true })).toBe("");
  });
});

describe("NotionTicketSource", () => {
  it("queries Ready pages, follows pagination, reads bodies and sorts by priority", async () => {
    const notion = fakeNotion([
      {
        status: 200,
        body: {
          results: [page("p1", { type: "select", select: { name: "P2" } })],
          has_more: true,
          next_cursor: "c2",
        },
      },
      { status: 200, body: { results: blocks, has_more: false, next_cursor: null } },
      {
        status: 200,
        body: {
          results: [page("p0", { type: "select", select: { name: "P0" } }, "Urgent")],
          has_more: false,
        },
      },
      { status: 200, body: { results: blocks.slice(0, 1), has_more: false } },
    ]);
    const source = new NotionTicketSource({
      token: "secret",
      dataSourceId: "ds",
      fetch: notion.fetchFn,
    });
    const tickets = await source.listReady();

    expect(tickets.map((ticket) => [ticket.title, ticket.priority])).toEqual([
      ["Urgent", 0],
      ["Add a byte formatter", 2],
    ]);
    expect(tickets[1]?.body).toContain("## Acceptance criteria\n- one two three four");
    expect(tickets[1]?.tags).toEqual(["dashboard"]);
    expect(tickets[1]?.url).toBe("https://notion.so/p1");

    expect(notion.calls[0]).toMatchObject({
      method: "POST",
      url: "https://api.notion.com/v1/data_sources/ds/query",
      body: { filter: { property: "Status", status: { equals: "Ready" } } },
    });
    expect(notion.calls[0]?.headers).toMatchObject({
      authorization: "Bearer secret",
      "notion-version": NOTION_VERSION,
    });
    expect(notion.calls[2]?.body).toMatchObject({ start_cursor: "c2" });
    expect(notion.calls[1]?.url).toBe("https://api.notion.com/v1/blocks/p1/children?page_size=100");
  });

  it("moves the page and leaves a comment, and surfaces errors without the token", async () => {
    const notion = fakeNotion([
      { status: 200, body: { object: "page" } },
      { status: 200, body: { object: "comment" } },
      { status: 401, body: { code: "unauthorized", message: "API token is invalid." } },
    ]);
    const source = new NotionTicketSource({
      token: "secret",
      dataSourceId: "ds",
      fetch: notion.fetchFn,
    });
    const ticket = { id: "p1", key: "p1", title: "t", body: "", priority: 1, tags: [], url: null };
    await source.transition(ticket, "Blocked", "x".repeat(3000));
    expect(notion.calls[0]).toMatchObject({
      method: "PATCH",
      url: "https://api.notion.com/v1/pages/p1",
      body: { properties: { Status: { status: { name: "Blocked" } } } },
    });
    expect(notion.calls[1]).toMatchObject({
      method: "POST",
      url: "https://api.notion.com/v1/comments",
    });
    const comment = notion.calls[1]?.body as
      | { rich_text: Array<{ text: { content: string } }> }
      | undefined;
    expect(comment?.rich_text[0]?.text.content).toHaveLength(2000);

    await expect(source.transition(ticket, "Done", null)).rejects.toThrow(
      /401: unauthorized API token is invalid/,
    );
  });
});
