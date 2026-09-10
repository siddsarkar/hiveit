import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ParsedTicketBody, Ticket } from "./ticket.ts";

/**
 * Prompts are Markdown files in `prompts/`, a protected path: the agent
 * cannot rewrite its own instructions. Templates use `{{name}}` placeholders
 * and every placeholder must be supplied, so a renamed variable fails loudly
 * instead of shipping a prompt with a hole in it.
 */

export const PROMPT_NAMES = ["author", "review"] as const;
export type PromptName = (typeof PROMPT_NAMES)[number];

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function renderTemplate(template: string, vars: Readonly<Record<string, string>>): string {
  const missing = new Set<string>();
  const rendered = template.replace(PLACEHOLDER, (_match, name: string) => {
    const value = vars[name];
    if (value === undefined) {
      missing.add(name);
      return "";
    }
    return value;
  });
  if (missing.size > 0) {
    throw new Error(`prompt template is missing variables: ${[...missing].join(", ")}`);
  }
  return rendered;
}

export interface PromptTemplates {
  readonly author: string;
  readonly review: string;
}

export const PROMPTS_DIR = join(import.meta.dirname, "..", "prompts");

export async function loadPromptTemplates(dir: string = PROMPTS_DIR): Promise<PromptTemplates> {
  const [author, review] = await Promise.all(
    PROMPT_NAMES.map((name) => readFile(join(dir, `${name}.md`), "utf8")),
  );
  return { author: author ?? "", review: review ?? "" };
}

export interface AuthorPromptInput {
  readonly ticket: Ticket;
  readonly parsed: ParsedTicketBody;
  readonly branch: string;
  readonly agentsMd: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  /** The gate's output from the previous attempt, when there was one. */
  readonly previousFailure: string | null;
  /** The reviewer's findings, when this is a rework round. */
  readonly reviewFeedback: string | null;
}

function criteriaList(parsed: ParsedTicketBody): string {
  return parsed.acceptanceCriteria.map((criterion) => `- ${criterion}`).join("\n");
}

export function buildAuthorPrompt(template: string, input: AuthorPromptInput): string {
  return renderTemplate(template, {
    ticket_key: input.ticket.key,
    ticket_title: input.ticket.title,
    ticket_url: input.ticket.url ?? "(no link)",
    ticket_description: input.parsed.description.length > 0 ? input.parsed.description : "(none)",
    acceptance_criteria: criteriaList(input.parsed),
    branch: input.branch,
    attempt: String(input.attempt),
    max_attempts: String(input.maxAttempts),
    previous_failure:
      input.previousFailure === null
        ? "This is the first attempt."
        : `The previous attempt did not pass the gate. Its output ends with:\n\n\`\`\`\n${input.previousFailure}\n\`\`\``,
    review_feedback:
      input.reviewFeedback === null
        ? "There is no review feedback yet."
        : `An independent reviewer asked for changes:\n\n${input.reviewFeedback}`,
    agents_md: input.agentsMd,
  });
}

export interface ReviewPromptInput {
  readonly ticket: Ticket;
  readonly parsed: ParsedTicketBody;
  readonly diff: string;
  readonly round: number;
  readonly agentsMd: string;
}

export function buildReviewPrompt(template: string, input: ReviewPromptInput): string {
  return renderTemplate(template, {
    ticket_key: input.ticket.key,
    ticket_title: input.ticket.title,
    ticket_description: input.parsed.description.length > 0 ? input.parsed.description : "(none)",
    acceptance_criteria: criteriaList(input.parsed),
    diff: input.diff,
    round: String(input.round),
    agents_md: input.agentsMd,
  });
}

/** Keeps a blob of tool output to a size a prompt can carry: the end is where the failure is. */
export function tail(text: string, maxChars = 6000): string {
  return text.length <= maxChars ? text : `…\n${text.slice(-maxChars)}`;
}
