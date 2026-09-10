import { z } from "zod";
import type { Ticket, TicketStatus } from "../ticket.ts";
import type { TicketSource } from "./source.ts";

/**
 * Notion as the ticket board. One data source (a database's table) with
 * these properties: `Name` (title), `Status` (status: Ready, In progress,
 * In review, Blocked, Done), `Priority` (a select like P0..P3, or a number),
 * `Tags` (multi-select). The page body is the description and holds the
 * "Acceptance criteria" heading and list.
 */

export const NOTION_VERSION = "2025-09-03";

const richText = z.array(z.looseObject({ plain_text: z.string().default("") })).default([]);

const pageSchema = z.looseObject({
  id: z.string(),
  url: z.url().optional(),
  properties: z.record(
    z.string(),
    z.looseObject({
      type: z.string(),
      title: richText.optional(),
      status: z.looseObject({ name: z.string() }).nullable().optional(),
      select: z.looseObject({ name: z.string() }).nullable().optional(),
      number: z.number().nullable().optional(),
      multi_select: z.array(z.looseObject({ name: z.string() })).optional(),
    }),
  ),
});

const querySchema = z.looseObject({
  results: z.array(pageSchema),
  has_more: z.boolean().default(false),
  next_cursor: z.string().nullable().default(null),
});

const blockSchema = z.looseObject({
  type: z.string(),
  has_children: z.boolean().default(false),
});

const blocksSchema = z.looseObject({
  results: z.array(z.record(z.string(), z.unknown())),
  has_more: z.boolean().default(false),
  next_cursor: z.string().nullable().default(null),
});

const errorSchema = z.looseObject({ message: z.string().optional(), code: z.string().optional() });

type Page = z.output<typeof pageSchema>;

/** `P0` sorts before `P3`; a number property is used as is; anything else is middling. */
export function priorityOf(page: Page): number {
  const property = page.properties.Priority;
  if (property?.number != null) {
    return property.number;
  }
  const digits = /\d+/.exec(property?.select?.name ?? "");
  return digits === null ? 3 : Number(digits[0]);
}

function titleOf(page: Page): string {
  const property = Object.values(page.properties).find((candidate) => candidate.type === "title");
  return (property?.title ?? []).map((part) => part.plain_text).join("");
}

function tagsOf(page: Page): string[] {
  return (page.properties.Tags?.multi_select ?? []).map((option) => option.name);
}

/** Notion blocks to Markdown: the shapes a ticket uses, everything else as its text. */
export function blockToMarkdown(block: Record<string, unknown>): string {
  const parsed = blockSchema.safeParse(block);
  if (!parsed.success) {
    return "";
  }
  const type = parsed.data.type;
  const payload = block[type];
  const text = richText
    .safeParse((payload as { rich_text?: unknown } | undefined)?.rich_text)
    .data?.map((part) => part.plain_text)
    .join("");
  const content = text ?? "";
  switch (type) {
    case "heading_1":
      return `# ${content}`;
    case "heading_2":
      return `## ${content}`;
    case "heading_3":
      return `### ${content}`;
    case "bulleted_list_item":
      return `- ${content}`;
    case "numbered_list_item":
      return `1. ${content}`;
    case "to_do": {
      const checked = (payload as { checked?: boolean } | undefined)?.checked === true;
      return `- [${checked ? "x" : " "}] ${content}`;
    }
    case "code":
      return `\`\`\`\n${content}\n\`\`\``;
    default:
      return content;
  }
}

export interface NotionTicketSourceOptions {
  readonly token: string;
  readonly dataSourceId: string;
  readonly fetch?: typeof fetch;
  readonly apiBase?: string;
}

export class NotionTicketSource implements TicketSource {
  private readonly options: NotionTicketSourceOptions;
  private readonly fetchFn: typeof fetch;
  private readonly apiBase: string;

  constructor(options: NotionTicketSourceOptions) {
    this.options = options;
    this.fetchFn = options.fetch ?? fetch;
    this.apiBase = (options.apiBase ?? "https://api.notion.com").replace(/\/+$/, "");
  }

  async listReady(): Promise<Ticket[]> {
    const tickets: Ticket[] = [];
    let cursor: string | null = null;
    do {
      const page: z.output<typeof querySchema> = querySchema.parse(
        await this.request("POST", `/v1/data_sources/${this.options.dataSourceId}/query`, {
          filter: { property: "Status", status: { equals: "Ready" } },
          sorts: [{ property: "Priority", direction: "ascending" }],
          page_size: 50,
          ...(cursor === null ? {} : { start_cursor: cursor }),
        }),
      );
      for (const result of page.results) {
        tickets.push({
          id: result.id,
          key: result.id.replace(/-/g, "").slice(-8),
          title: titleOf(result),
          body: await this.pageBody(result.id),
          priority: priorityOf(result),
          tags: tagsOf(result),
          url: result.url ?? null,
        });
      }
      cursor = page.has_more ? page.next_cursor : null;
    } while (cursor !== null);
    return tickets.sort((a, b) => a.priority - b.priority || a.key.localeCompare(b.key));
  }

  async transition(ticket: Ticket, status: TicketStatus, note: string | null): Promise<void> {
    await this.request("PATCH", `/v1/pages/${ticket.id}`, {
      properties: { Status: { status: { name: status } } },
    });
    if (note !== null) {
      await this.request("POST", "/v1/comments", {
        parent: { page_id: ticket.id },
        rich_text: [{ type: "text", text: { content: note.slice(0, 2000) } }],
      });
    }
  }

  private async pageBody(pageId: string): Promise<string> {
    const lines: string[] = [];
    let cursor: string | null = null;
    do {
      const query = cursor === null ? "" : `&start_cursor=${encodeURIComponent(cursor)}`;
      const page: z.output<typeof blocksSchema> = blocksSchema.parse(
        await this.request("GET", `/v1/blocks/${pageId}/children?page_size=100${query}`, null),
      );
      for (const block of page.results) {
        lines.push(blockToMarkdown(block));
      }
      cursor = page.has_more ? page.next_cursor : null;
    } while (cursor !== null);
    return lines.join("\n");
  }

  private async request(
    method: "GET" | "POST" | "PATCH",
    path: string,
    body: unknown,
  ): Promise<unknown> {
    const response = await this.fetchFn(`${this.apiBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.options.token}`,
        "notion-version": NOTION_VERSION,
        ...(body === null ? {} : { "content-type": "application/json" }),
      },
      body: body === null ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const error = errorSchema.safeParse(parsed);
      const detail = error.success
        ? `${error.data.code ?? ""} ${error.data.message ?? ""}`.trim()
        : text.slice(0, 200);
      throw new Error(`Notion ${method} ${path} failed with ${response.status}: ${detail}`);
    }
    return parsed;
  }
}
