import type { LedgerEntry, TicketOutcomeKind } from "./ledger.ts";

/**
 * The daily digest: what got a pull request, what got blocked and why, and
 * what it all cost. You are not reviewing the code, but you should still be
 * reading the outcomes.
 */

export interface DigestTicket {
  readonly ticketId: string;
  readonly title: string;
  readonly outcome: TicketOutcomeKind | null;
  readonly detail: string;
  readonly url: string | null;
  readonly costUsd: number;
  readonly runs: number;
}

export interface DigestSummary {
  readonly since: Date;
  readonly until: Date;
  readonly tickets: readonly DigestTicket[];
  readonly totalCostUsd: number;
}

export function summarizeLedger(
  entries: readonly LedgerEntry[],
  since: Date,
  until: Date,
): DigestSummary {
  const byTicket = new Map<
    string,
    {
      title: string;
      outcome: TicketOutcomeKind | null;
      detail: string;
      url: string | null;
      costUsd: number;
      runs: number;
    }
  >();
  for (const entry of entries) {
    const at = Date.parse(entry.at);
    if (at < since.getTime() || at > until.getTime()) {
      continue;
    }
    const ticket = byTicket.get(entry.ticketId) ?? {
      title: entry.ticketTitle,
      outcome: null,
      detail: "",
      url: null,
      costUsd: 0,
      runs: 0,
    };
    if (entry.ticketTitle.length > 0) {
      ticket.title = entry.ticketTitle;
    }
    if (entry.phase === "outcome") {
      ticket.outcome = entry.outcome ?? null;
      ticket.detail = entry.detail ?? "";
      ticket.url = entry.url ?? ticket.url;
    } else {
      ticket.costUsd += entry.costUsd;
      ticket.runs += 1;
    }
    byTicket.set(entry.ticketId, ticket);
  }
  const tickets = [...byTicket.entries()]
    .map(([ticketId, ticket]) => ({ ticketId, ...ticket }))
    .sort((a, b) => a.title.localeCompare(b.title));
  return {
    since,
    until,
    tickets,
    totalCostUsd: tickets.reduce((sum, ticket) => sum + ticket.costUsd, 0),
  };
}

const HEADINGS: Readonly<Record<TicketOutcomeKind, string>> = {
  "in-review": "Pull requests waiting for a person",
  blocked: "Blocked",
  skipped: "Skipped",
};

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .find((line) => line.trim().length > 0)
      ?.trim() ?? ""
  );
}

export function renderDigest(summary: DigestSummary): string {
  const range = `${summary.since.toISOString().slice(0, 16)} to ${summary.until.toISOString().slice(0, 16)} UTC`;
  const lines = [`# hiveit agent digest, ${range}`, ""];
  if (summary.tickets.length === 0) {
    lines.push("Nothing happened: no tickets were picked up.");
    return lines.join("\n");
  }
  for (const outcome of ["in-review", "blocked", "skipped"] as const) {
    const tickets = summary.tickets.filter((ticket) => ticket.outcome === outcome);
    if (tickets.length === 0) {
      continue;
    }
    lines.push(`## ${HEADINGS[outcome]} (${tickets.length})`, "");
    for (const ticket of tickets) {
      const link = ticket.url === null ? "" : ` ${ticket.url}`;
      const cost =
        ticket.runs > 0
          ? ` ($${ticket.costUsd.toFixed(2)}, ${ticket.runs} run${ticket.runs === 1 ? "" : "s"})`
          : "";
      lines.push(`- **${ticket.title || ticket.ticketId}**${cost}${link}`);
      const detail = firstLine(ticket.detail);
      if (detail.length > 0) {
        lines.push(`  ${detail}`);
      }
    }
    lines.push("");
  }
  const unfinished = summary.tickets.filter((ticket) => ticket.outcome === null);
  if (unfinished.length > 0) {
    lines.push(`## Still running or interrupted (${unfinished.length})`, "");
    for (const ticket of unfinished) {
      lines.push(
        `- **${ticket.title || ticket.ticketId}** ($${ticket.costUsd.toFixed(2)}, ${ticket.runs} runs)`,
      );
    }
    lines.push("");
  }
  lines.push(`Total spend: $${summary.totalCostUsd.toFixed(2)}.`);
  return lines.join("\n");
}

/** Slack incoming webhooks take `{ text }` and answer "ok". */
export async function postToSlack(
  webhookUrl: string,
  text: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchFn(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    throw new Error(`Slack webhook failed with ${response.status}`);
  }
}
