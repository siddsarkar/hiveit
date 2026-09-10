import { describe, expect, it } from "vitest";
import {
  buildAuthorPrompt,
  buildReviewPrompt,
  loadPromptTemplates,
  PROMPTS_DIR,
  renderTemplate,
  tail,
} from "./prompts.ts";
import { makeTicket } from "./testing/fakes.ts";
import { parseTicketBody } from "./ticket.ts";

describe("renderTemplate", () => {
  it("fills placeholders and fails loudly on missing ones", () => {
    expect(renderTemplate("Hello {{ name }}, {{name}}!", { name: "x" })).toBe("Hello x, x!");
    expect(() => renderTemplate("{{a}} {{b}}", { a: "1" })).toThrow(/missing variables: b/);
  });
});

describe("the real prompt files", () => {
  it("load and render with every variable the code supplies", async () => {
    const templates = await loadPromptTemplates(PROMPTS_DIR);
    const ticket = makeTicket({ url: "https://notion.so/T-1" });
    const parsed = parseTicketBody(ticket.body);
    const author = buildAuthorPrompt(templates.author, {
      ticket,
      parsed,
      branch: "agent/t-1",
      agentsMd: "MANUAL",
      attempt: 2,
      maxAttempts: 3,
      previousFailure: "FAIL x.test.ts",
      reviewFeedback: null,
    });
    expect(author).toContain("T-1 — Add a byte formatter");
    expect(author).toContain("attempt 2 of 3");
    expect(author).toContain("FAIL x.test.ts");
    expect(author).toContain("There is no review feedback yet.");
    expect(author).toContain("- `formatBytes(1536)`");
    expect(author).toContain("MANUAL");
    expect(author).not.toContain("{{");

    const review = buildReviewPrompt(templates.review, {
      ticket,
      parsed,
      diff: "diff --git a b",
      round: 1,
      agentsMd: "MANUAL",
    });
    expect(review).toContain("review round 1");
    expect(review).toContain("diff --git a b");
    expect(review).toContain('"verdict": "approve" | "request_changes"');
    expect(review).not.toContain("{{");
  });

  it("describes a first attempt and a rework round differently", () => {
    const ticket = makeTicket();
    const parsed = parseTicketBody("## Acceptance criteria\n- one two three four");
    const first = buildAuthorPrompt(
      "{{previous_failure}}|{{review_feedback}}|{{ticket_description}}",
      {
        ticket,
        parsed,
        branch: "b",
        agentsMd: "",
        attempt: 1,
        maxAttempts: 1,
        previousFailure: null,
        reviewFeedback: "fix the name",
      },
    );
    expect(first).toBe(
      "This is the first attempt.|An independent reviewer asked for changes:\n\nfix the name|(none)",
    );
  });
});

describe("tail", () => {
  it("keeps the end of long output", () => {
    expect(tail("short")).toBe("short");
    expect(tail("a".repeat(100), 10)).toBe(`…\n${"a".repeat(10)}`);
  });
});
