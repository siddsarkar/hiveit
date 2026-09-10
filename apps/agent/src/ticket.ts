/**
 * A ticket is the unit of work. The loop refuses vague ones rather than
 * guessing: without acceptance criteria written as testable statements there
 * is nothing for the tests-first rule to test, and nothing for the reviewer
 * to hold the change to.
 */

export const TICKET_STATUSES = ["Ready", "In progress", "In review", "Blocked", "Done"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const RESTRICTED_TAG = "pipeline:restricted";

export interface Ticket {
  /** Source-specific identifier (a Notion page id, a file name). */
  readonly id: string;
  /** Short, human-readable handle used in branch names and PR titles. */
  readonly key: string;
  readonly title: string;
  /** Markdown: a description and an "Acceptance criteria" section. */
  readonly body: string;
  /** Lower runs first. */
  readonly priority: number;
  readonly tags: readonly string[];
  readonly url: string | null;
}

export interface ParsedTicketBody {
  readonly description: string;
  readonly acceptanceCriteria: readonly string[];
}

export type TicketProblemCode =
  | "missing-title"
  | "missing-acceptance-criteria"
  | "vague-criterion"
  | "restricted";

export interface TicketProblem {
  readonly code: TicketProblemCode;
  readonly message: string;
}

const CRITERIA_HEADING = /^#{1,6}\s*acceptance\s+criteria\s*:?\s*$/i;
const HEADING = /^#{1,6}\s/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?(.*\S)\s*$/;
const MIN_CRITERION_WORDS = 4;

/** Splits the body into the description and the acceptance criteria list items. */
export function parseTicketBody(body: string): ParsedTicketBody {
  const description: string[] = [];
  const criteria: string[] = [];
  let inCriteria = false;
  for (const line of body.split(/\r?\n/)) {
    if (CRITERIA_HEADING.test(line)) {
      inCriteria = true;
      continue;
    }
    if (inCriteria && HEADING.test(line)) {
      inCriteria = false;
    }
    if (inCriteria) {
      const item = LIST_ITEM.exec(line);
      if (item?.[1] !== undefined) {
        criteria.push(item[1]);
      }
      continue;
    }
    description.push(line);
  }
  return { description: description.join("\n").trim(), acceptanceCriteria: criteria };
}

/** Whether a criterion reads like something a test could assert. */
function isVague(criterion: string): boolean {
  const words = criterion.split(/\s+/).filter((word) => word.length > 0);
  return words.length < MIN_CRITERION_WORDS || criterion.trim().endsWith("?");
}

export function validateTicket(ticket: Ticket): TicketProblem[] {
  const problems: TicketProblem[] = [];
  if (ticket.title.trim().length === 0) {
    problems.push({ code: "missing-title", message: "the ticket has no title" });
  }
  const parsed = parseTicketBody(ticket.body);
  if (parsed.acceptanceCriteria.length === 0) {
    problems.push({
      code: "missing-acceptance-criteria",
      message:
        'add an "Acceptance criteria" section with at least one testable statement per line; the agent does not guess',
    });
  }
  for (const criterion of parsed.acceptanceCriteria) {
    if (isVague(criterion)) {
      problems.push({
        code: "vague-criterion",
        message: `"${criterion}" is not a testable statement; say what is observable and how`,
      });
    }
  }
  if (ticket.tags.includes(RESTRICTED_TAG)) {
    problems.push({
      code: "restricted",
      message: `tagged ${RESTRICTED_TAG}: this ticket needs a person in the loop and is not for the autonomous pipeline`,
    });
  }
  return problems;
}

export function slugify(text: string, maxLength = 40): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

/** `agent/<key>-<title>`: the prefix is what the blast-radius check enforces on. */
export function branchNameFor(ticket: Ticket): string {
  const key = slugify(ticket.key, 24);
  const title = slugify(ticket.title);
  return title.length > 0 ? `agent/${key}-${title}` : `agent/${key}`;
}

/** Tickets are worked in priority order, then oldest key first for a stable order. */
export function sortByPriority(tickets: readonly Ticket[]): Ticket[] {
  return [...tickets].sort((a, b) => a.priority - b.priority || a.key.localeCompare(b.key));
}
