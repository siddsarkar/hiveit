import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

/**
 * Every model run and every ticket outcome is one appended line. The ledger
 * is what the cost caps are checked against and what the daily digest is
 * rendered from, so it is the loop's memory between ticks.
 */

export const LEDGER_PHASES = ["author", "review", "outcome"] as const;
export type LedgerPhase = (typeof LEDGER_PHASES)[number];

export const TICKET_OUTCOMES = ["in-review", "blocked", "skipped"] as const;
export type TicketOutcomeKind = (typeof TICKET_OUTCOMES)[number];

export const ledgerEntrySchema = z.object({
  at: z.iso.datetime(),
  ticketId: z.string().min(1),
  ticketTitle: z.string().default(""),
  phase: z.enum(LEDGER_PHASES),
  costUsd: z.number().min(0),
  turns: z.number().int().min(0).optional(),
  outcome: z.enum(TICKET_OUTCOMES).optional(),
  detail: z.string().optional(),
  url: z.string().optional(),
});

export type LedgerEntry = z.output<typeof ledgerEntrySchema>;
export type NewLedgerEntry = z.input<typeof ledgerEntrySchema>;

export interface CostLedger {
  record(entry: NewLedgerEntry): Promise<void>;
  /** Everything ever spent on a ticket, across ticks and review rounds. */
  spentForTicket(ticketId: string): Promise<number>;
  /** Everything spent at or after `since`, for the daily cap. */
  spentSince(since: Date): Promise<number>;
  entriesSince(since: Date): Promise<LedgerEntry[]>;
}

function sumCost(entries: readonly LedgerEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.costUsd, 0);
}

export class InMemoryLedger implements CostLedger {
  readonly entries: LedgerEntry[] = [];

  async record(entry: NewLedgerEntry): Promise<void> {
    this.entries.push(ledgerEntrySchema.parse(entry));
  }

  async spentForTicket(ticketId: string): Promise<number> {
    return sumCost(this.entries.filter((entry) => entry.ticketId === ticketId));
  }

  async spentSince(since: Date): Promise<number> {
    return sumCost(await this.entriesSince(since));
  }

  async entriesSince(since: Date): Promise<LedgerEntry[]> {
    return this.entries.filter((entry) => Date.parse(entry.at) >= since.getTime());
  }
}

/**
 * JSON lines on disk. Appends are atomic at the line level; a torn or
 * hand-edited line is skipped rather than taking the loop down, and the
 * caller can see how many were skipped.
 */
export class FileLedger implements CostLedger {
  private readonly path: string;
  skippedLines = 0;

  constructor(path: string) {
    this.path = path;
  }

  async record(entry: NewLedgerEntry): Promise<void> {
    const validated = ledgerEntrySchema.parse(entry);
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(validated)}\n`, "utf8");
  }

  async spentForTicket(ticketId: string): Promise<number> {
    return sumCost((await this.readAll()).filter((entry) => entry.ticketId === ticketId));
  }

  async spentSince(since: Date): Promise<number> {
    return sumCost(await this.entriesSince(since));
  }

  async entriesSince(since: Date): Promise<LedgerEntry[]> {
    return (await this.readAll()).filter((entry) => Date.parse(entry.at) >= since.getTime());
  }

  private async readAll(): Promise<LedgerEntry[]> {
    let raw: string;
    try {
      raw = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }
    const entries: LedgerEntry[] = [];
    this.skippedLines = 0;
    for (const line of raw.split("\n")) {
      if (line.trim().length === 0) {
        continue;
      }
      try {
        entries.push(ledgerEntrySchema.parse(JSON.parse(line)));
      } catch {
        this.skippedLines += 1;
      }
    }
    return entries;
  }
}

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
