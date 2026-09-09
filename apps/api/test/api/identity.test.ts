import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bearer,
  buildTestApp,
  createProject,
  type Payload,
  type ProjectFixture,
  type TestContext,
} from "./helpers.ts";

function event(name: string, distinctId: string, properties: Record<string, unknown> = {}) {
  return { event_id: randomUUID(), event: name, distinct_id: distinctId, properties };
}

describe("identity over the HTTP API", () => {
  let context: TestContext;
  let project: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp();
    project = await createProject(context);
  });

  afterEach(async () => {
    await context.close();
  });

  function ingest(payload: Payload, token = project.writeKey) {
    return context.app.inject({ method: "POST", url: "/e", headers: bearer(token), payload });
  }

  function lookup(distinctId: string, token = project.readKey) {
    return context.app.inject({
      method: "GET",
      url: `/api/v1/persons?distinct_id=${encodeURIComponent(distinctId)}`,
      headers: bearer(token),
    });
  }

  it("applies $identify and $create_alias in order and stores the events too", async () => {
    const response = await ingest({
      events: [
        event("page_view", "anon-1", { path: "/" }),
        event("$identify", "user-42", { $anon_distinct_id: "anon-1", $set: { plan: "pro" } }),
        event("$create_alias", "user-42", { $alias: "legacy-7" }),
        event("signup", "user-42"),
      ],
    });
    expect(response.statusCode).toBe(202);

    const person = await lookup("anon-1");
    expect(person.statusCode).toBe(200);
    expect(person.json().person).toEqual({
      id: expect.any(String),
      is_identified: true,
      properties: { plan: "pro" },
      distinct_ids: ["anon-1", "legacy-7", "user-42"],
      created_at: expect.any(String),
      updated_at: expect.any(String),
    });
    expect((await lookup("user-42")).json().person.id).toBe(person.json().person.id);

    await context.deps.eventBuffer.flush();
    expect(context.store.inserted.map((stored) => stored.name)).toEqual([
      "page_view",
      "$identify",
      "$create_alias",
      "signup",
    ]);
  });

  it("scopes persons to the key's project", async () => {
    const other = await createProject(context, "Other");
    await ingest({ events: [event("$identify", "user-42", { $anon_distinct_id: "anon-1" })] });
    expect((await lookup("user-42", other.readKey)).statusCode).toBe(404);
    expect((await lookup("user-42")).statusCode).toBe(200);
  });

  it("rejects malformed reserved events with a path into the properties", async () => {
    const missingAlias = await ingest({ events: [event("$create_alias", "user-42")] });
    expect(missingAlias.statusCode).toBe(400);
    expect(missingAlias.json().error.details).toEqual([
      { path: "/events/0/properties/$alias", message: expect.any(String) },
    ]);

    const badAnon = await ingest({
      events: [event("$identify", "user-42", { $anon_distinct_id: 42 })],
    });
    expect(badAnon.statusCode).toBe(400);
    expect(badAnon.json().error.details[0].path).toBe("/events/0/properties/$anon_distinct_id");
    expect(context.identity.canonicalState(project.projectId)).toEqual([]);
  });

  it("requires a read key to look persons up and validates the query", async () => {
    expect((await lookup("x", project.writeKey)).statusCode).toBe(403);
    const missing = await context.app.inject({
      method: "GET",
      url: "/api/v1/persons",
      headers: bearer(project.readKey),
    });
    expect(missing.statusCode).toBe(400);
    expect((await lookup("nobody")).statusCode).toBe(404);
  });

  it("never merges two identified users, but still accepts the batch", async () => {
    await ingest({ events: [event("$identify", "user-1", { $anon_distinct_id: "anon-1" })] });
    await ingest({ events: [event("$identify", "user-2", { $anon_distinct_id: "anon-2" })] });
    const refused = await ingest({
      events: [event("$identify", "user-2", { $anon_distinct_id: "user-1", $set: { plan: "x" } })],
    });
    expect(refused.statusCode).toBe(202);

    const state = context.identity.canonicalState(project.projectId);
    expect(state.map((person) => person.distinctIds)).toEqual([
      ["anon-1", "user-1"],
      ["anon-2", "user-2"],
    ]);
    expect((await lookup("user-2")).json().person.properties).toEqual({ plan: "x" });
  });

  it("is safe to retry: re-sending an identify batch changes nothing", async () => {
    const batch = {
      events: [
        event("$identify", "user-42", { $anon_distinct_id: "anon-1", $set: { plan: "pro" } }),
      ],
    };
    expect((await ingest(batch)).statusCode).toBe(202);
    const once = context.identity.canonicalState(project.projectId);
    expect((await ingest(batch)).statusCode).toBe(202);
    expect(context.identity.canonicalState(project.projectId)).toEqual(once);
  });
});
