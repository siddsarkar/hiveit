import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { recordingLogger } from "../log.ts";
import { FIXED_NOW } from "../testing/fakes.ts";
import {
  FileTicketSource,
  parseFrontMatter,
  serializeFrontMatter,
  ticketFromFile,
} from "./file-source.ts";
import { ReadOnlyTicketSource } from "./source.ts";

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const TICKET = [
  "---",
  "key: T-7",
  "title: Add a byte formatter",
  "priority: 1",
  "status: Ready",
  "tags: dashboard, good-first",
  "url: https://example/T-7",
  "---",
  "Body text.",
  "",
  "## Acceptance criteria",
  "- one two three four five",
  "",
].join("\n");

async function ticketsDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "hiveit-tickets-"));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, name), content, "utf8");
  }
  return dir;
}

describe("front matter", () => {
  it("round-trips fields and leaves files without front matter alone", () => {
    const parsed = parseFrontMatter(TICKET);
    expect(parsed.fields).toMatchObject({
      key: "T-7",
      priority: "1",
      tags: "dashboard, good-first",
    });
    expect(parsed.body.startsWith("Body text.")).toBe(true);
    expect(serializeFrontMatter(parsed.fields, parsed.body)).toBe(TICKET);
    expect(parseFrontMatter("no front matter")).toEqual({ fields: {}, body: "no front matter" });
  });

  it("maps a file to a ticket with sensible defaults", () => {
    const ticket = ticketFromFile("T-7.md", TICKET);
    expect(ticket).toMatchObject({
      id: "T-7.md",
      key: "T-7",
      title: "Add a byte formatter",
      priority: 1,
      tags: ["dashboard", "good-first"],
      url: "https://example/T-7",
      status: "Ready",
    });
    const bare = ticketFromFile("bare-ticket.md", "just a body");
    expect(bare).toMatchObject({
      key: "bare-ticket",
      title: "",
      priority: 3,
      tags: [],
      url: null,
      status: "Ready",
    });
    expect(ticketFromFile("x.md", "---\npriority: lots\nstatus: Weird\n---\n").priority).toBe(3);
  });
});

describe("FileTicketSource", () => {
  it("lists Ready tickets by priority and writes transitions back", async () => {
    const dir = await ticketsDir({
      "T-7.md": TICKET,
      "T-8.md": TICKET.replace("key: T-7", "key: T-8").replace("priority: 1", "priority: 0"),
      "done.md": TICKET.replace("status: Ready", "status: Done"),
      "notes.txt": "ignored",
    });
    const source = new FileTicketSource(dir, () => FIXED_NOW);
    const ready = await source.listReady();
    expect(ready.map((ticket) => ticket.key)).toEqual(["T-8", "T-7"]);

    const first = ready[0];
    if (first === undefined) {
      throw new Error("expected a ticket");
    }
    await source.transition(first, "In progress", "started on agent/t-8");
    await source.transition(first, "Blocked", "gate stayed red");
    const written = await readFile(join(dir, "T-8.md"), "utf8");
    expect(written).toContain("status: Blocked");
    expect(written).toContain("## Agent log");
    expect(written).toContain(`- ${FIXED_NOW.toISOString()} In progress: started on agent/t-8`);
    expect(written).toContain(`- ${FIXED_NOW.toISOString()} Blocked: gate stayed red`);
    expect(written.match(/## Agent log/g)).toHaveLength(1);
    expect((await source.listReady()).map((ticket) => ticket.key)).toEqual(["T-7"]);
  });
});

describe("ReadOnlyTicketSource", () => {
  it("reads through but only logs transitions", async () => {
    const dir = await ticketsDir({ "T-7.md": TICKET });
    const log = recordingLogger();
    const source = new ReadOnlyTicketSource(new FileTicketSource(dir), log);
    const [ticket] = await source.listReady();
    if (ticket === undefined) {
      throw new Error("expected a ticket");
    }
    await source.transition(ticket, "Blocked", null);
    expect(await readFile(join(dir, "T-7.md"), "utf8")).toBe(TICKET);
    expect(log.lines[0]).toMatchObject({
      message: "local mode: would move the ticket",
      fields: { status: "Blocked" },
    });
  });
});
