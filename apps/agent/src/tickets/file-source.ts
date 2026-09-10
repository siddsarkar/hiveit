import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { TICKET_STATUSES, type Ticket, type TicketStatus } from "../ticket.ts";
import type { TicketSource } from "./source.ts";

/**
 * Tickets as Markdown files with a small front matter block. Enough to run
 * the loop against a directory, which is how it is tried locally and how
 * it is tested; Notion is the source in production.
 *
 *   ---
 *   key: T-12
 *   title: Add a byte formatter to the dashboard
 *   priority: 2
 *   status: Ready
 *   tags: dashboard
 *   ---
 *   Description...
 *
 *   ## Acceptance criteria
 *   - ...
 */

export interface FrontMatter {
  readonly fields: Readonly<Record<string, string>>;
  readonly body: string;
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function parseFrontMatter(text: string): FrontMatter {
  const match = FRONT_MATTER.exec(text);
  if (match === null) {
    return { fields: {}, body: text };
  }
  const fields: Record<string, string> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator === -1) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key.length > 0) {
      fields[key] = value;
    }
  }
  return { fields, body: text.slice(match[0].length) };
}

export function serializeFrontMatter(
  fields: Readonly<Record<string, string>>,
  body: string,
): string {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${value}`);
  return `---\n${lines.join("\n")}\n---\n${body}`;
}

function isStatus(value: string): value is TicketStatus {
  return (TICKET_STATUSES as readonly string[]).includes(value);
}

export function ticketFromFile(path: string, text: string): Ticket & { status: TicketStatus } {
  const { fields, body } = parseFrontMatter(text);
  const name = basename(path).replace(/\.md$/, "");
  const status = fields.status ?? "Ready";
  const priority = Number(fields.priority ?? "3");
  return {
    id: basename(path),
    key: fields.key ?? name,
    title: fields.title ?? "",
    body,
    priority: Number.isFinite(priority) ? priority : 3,
    tags: (fields.tags ?? "")
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0),
    url: fields.url ?? null,
    status: isStatus(status) ? status : "Ready",
  };
}

export class FileTicketSource implements TicketSource {
  private readonly dir: string;
  private readonly now: () => Date;

  constructor(dir: string, now: () => Date = () => new Date()) {
    this.dir = dir;
    this.now = now;
  }

  async listReady(): Promise<Ticket[]> {
    const names = (await readdir(this.dir)).filter((name) => name.endsWith(".md")).sort();
    const tickets: Ticket[] = [];
    for (const name of names) {
      const ticket = ticketFromFile(name, await readFile(join(this.dir, name), "utf8"));
      if (ticket.status === "Ready") {
        const { status: _status, ...rest } = ticket;
        tickets.push(rest);
      }
    }
    return tickets.sort((a, b) => a.priority - b.priority || a.key.localeCompare(b.key));
  }

  async transition(ticket: Ticket, status: TicketStatus, note: string | null): Promise<void> {
    const path = join(this.dir, ticket.id);
    const { fields, body } = parseFrontMatter(await readFile(path, "utf8"));
    const stamp = this.now().toISOString();
    const log = note === null ? `- ${stamp} ${status}` : `- ${stamp} ${status}: ${note}`;
    const section = body.includes("\n## Agent log") ? "" : "\n\n## Agent log\n";
    await writeFile(
      path,
      serializeFrontMatter(
        { ...fields, status },
        `${body.replace(/\s+$/, "")}${section}\n${log}\n`,
      ),
      "utf8",
    );
  }
}
