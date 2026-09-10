import type { Logger } from "../log.ts";
import type { Ticket, TicketStatus } from "../ticket.ts";

/** Where tickets come from and where their status goes back to. */
export interface TicketSource {
  /** Tickets with status Ready, highest priority first. */
  listReady(): Promise<Ticket[]>;
  /** Moves a ticket and, when given, leaves a note explaining why. */
  transition(ticket: Ticket, status: TicketStatus, note: string | null): Promise<void>;
}

/** Local mode: reads for real, writes nothing, says what it would have written. */
export class ReadOnlyTicketSource implements TicketSource {
  private readonly inner: TicketSource;
  private readonly log: Logger;

  constructor(inner: TicketSource, log: Logger) {
    this.inner = inner;
    this.log = log;
  }

  listReady(): Promise<Ticket[]> {
    return this.inner.listReady();
  }

  async transition(ticket: Ticket, status: TicketStatus, note: string | null): Promise<void> {
    this.log.info("local mode: would move the ticket", { ticket: ticket.key, status, note });
  }
}
