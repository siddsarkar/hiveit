import { describe, expect, it } from "vitest";
import { makeTicket } from "./testing/fakes.ts";
import {
  branchNameFor,
  parseTicketBody,
  slugify,
  sortByPriority,
  validateTicket,
} from "./ticket.ts";

describe("parseTicketBody", () => {
  it("separates the description from the acceptance criteria list", () => {
    const parsed = parseTicketBody(makeTicket().body);
    expect(parsed.description).toBe("Numbers in the dashboard should read as sizes.");
    expect(parsed.acceptanceCriteria).toEqual([
      "`formatBytes(1536)` returns `1.5 KB` in the dashboard format helpers",
      "`formatBytes(0)` returns `0 B` and negative input throws a RangeError",
    ]);
  });

  it("accepts numbered, starred and checkbox items, and stops at the next heading", () => {
    const parsed = parseTicketBody(
      [
        "Intro",
        "### Acceptance Criteria:",
        "1. First criterion with enough words",
        "* [ ] Second criterion with enough words",
        "- [x] Third criterion with enough words",
        "## Notes",
        "- not a criterion",
      ].join("\n"),
    );
    expect(parsed.acceptanceCriteria).toHaveLength(3);
    expect(parsed.description).toContain("Intro");
    expect(parsed.description).toContain("- not a criterion");
  });

  it("returns no criteria when the section is missing", () => {
    expect(parseTicketBody("Just words").acceptanceCriteria).toEqual([]);
  });
});

describe("validateTicket", () => {
  it("accepts a ticket with a title and testable criteria", () => {
    expect(validateTicket(makeTicket())).toEqual([]);
  });

  it("rejects vague tickets rather than guessing", () => {
    const codes = (ticket: Parameters<typeof validateTicket>[0]) =>
      validateTicket(ticket).map((problem) => problem.code);
    expect(codes(makeTicket({ title: "  " }))).toContain("missing-title");
    expect(codes(makeTicket({ body: "No criteria here" }))).toEqual([
      "missing-acceptance-criteria",
    ]);
    expect(
      codes(makeTicket({ body: "## Acceptance criteria\n- works\n- is it fast enough for us?" })),
    ).toEqual(["vague-criterion", "vague-criterion"]);
  });

  it("flags restricted tickets so the loop leaves them alone", () => {
    const problems = validateTicket(makeTicket({ tags: ["pipeline:restricted"] }));
    expect(problems.map((problem) => problem.code)).toEqual(["restricted"]);
  });
});

describe("naming and ordering", () => {
  it("slugifies for branch names and keeps the agent/ prefix", () => {
    expect(slugify("Add a byte formatter!", 12)).toBe("add-a-byte-f");
    expect(branchNameFor(makeTicket())).toBe("agent/t-1-add-a-byte-formatter");
    expect(branchNameFor(makeTicket({ key: "ABC 123", title: "" }))).toBe("agent/abc-123");
  });

  it("sorts by priority then key", () => {
    const sorted = sortByPriority([
      makeTicket({ key: "B", priority: 2 }),
      makeTicket({ key: "C", priority: 1 }),
      makeTicket({ key: "A", priority: 2 }),
    ]);
    expect(sorted.map((ticket) => ticket.key)).toEqual(["C", "A", "B"]);
  });
});
