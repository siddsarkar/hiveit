import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bearer, buildTestApp, type Payload, type TestContext } from "./helpers.ts";

describe("admin API", () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await buildTestApp();
  });

  afterEach(async () => {
    await context.close();
  });

  function admin(method: "GET" | "POST" | "DELETE", url: string, payload?: Payload) {
    return context.app.inject({ method, url, headers: bearer(context.adminToken), payload });
  }

  it("rejects requests without the admin token", async () => {
    const missing = await context.app.inject({ method: "GET", url: "/api/v1/admin/projects" });
    expect(missing.statusCode).toBe(401);

    const wrong = await context.app.inject({
      method: "GET",
      url: "/api/v1/admin/projects",
      headers: bearer(`${context.adminToken}x`),
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe("unauthorized");
  });

  it("creates a project with one key of each kind, revealing secrets once", async () => {
    const response = await admin("POST", "/api/v1/admin/projects", { name: "  Acme  " });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.project).toEqual({
      id: expect.any(String),
      name: "Acme",
      created_at: expect.any(String),
    });
    expect(body.api_keys).toHaveLength(2);
    const kinds = body.api_keys.map((key: { kind: string }) => key.kind).sort();
    expect(kinds).toEqual(["read", "write"]);
    for (const key of body.api_keys) {
      expect(key.project_id).toBe(body.project.id);
      expect(key.secret.startsWith(key.key_prefix)).toBe(true);
      expect(key.revoked_at).toBeNull();
    }

    const listed = await admin("GET", `/api/v1/admin/projects/${body.project.id}/keys`);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().api_keys).toHaveLength(2);
    expect(listed.body).not.toContain("secret");

    const projects = await admin("GET", "/api/v1/admin/projects");
    expect(projects.json().projects).toEqual([body.project]);
  });

  it("validates project names and ids", async () => {
    expect((await admin("POST", "/api/v1/admin/projects", { name: "   " })).statusCode).toBe(400);
    expect(
      (await admin("POST", "/api/v1/admin/projects", { name: "x", extra: 1 })).statusCode,
    ).toBe(400);
    expect((await admin("GET", "/api/v1/admin/projects/not-a-uuid/keys")).statusCode).toBe(400);
    expect((await admin("GET", `/api/v1/admin/projects/${randomUUID()}/keys`)).statusCode).toBe(
      404,
    );
  });

  it("issues and revokes keys, and revocation takes effect immediately", async () => {
    const created = (await admin("POST", "/api/v1/admin/projects", { name: "Acme" })).json();
    const issued = await admin("POST", `/api/v1/admin/projects/${created.project.id}/keys`, {
      kind: "write",
      name: "Backend",
    });
    expect(issued.statusCode).toBe(201);
    const key = issued.json();
    expect(key.kind).toBe("write");
    expect(key.name).toBe("Backend");

    const event = {
      events: [{ event_id: randomUUID(), event: "signup", distinct_id: "u1" }],
    };
    const before = await context.app.inject({
      method: "POST",
      url: "/e",
      headers: bearer(key.secret),
      payload: event,
    });
    expect(before.statusCode).toBe(202);

    expect((await admin("DELETE", `/api/v1/admin/keys/${key.id}`)).statusCode).toBe(204);
    expect((await admin("DELETE", `/api/v1/admin/keys/${key.id}`)).statusCode).toBe(404);

    // Would still be cached by the authenticator without explicit invalidation.
    const after = await context.app.inject({
      method: "POST",
      url: "/e",
      headers: bearer(key.secret),
      payload: event,
    });
    expect(after.statusCode).toBe(401);

    const keys = (await admin("GET", `/api/v1/admin/projects/${created.project.id}/keys`)).json();
    const revoked = keys.api_keys.find((candidate: { id: string }) => candidate.id === key.id);
    expect(revoked.revoked_at).toEqual(expect.any(String));
  });

  it("refuses to issue keys for unknown projects", async () => {
    const response = await admin("POST", `/api/v1/admin/projects/${randomUUID()}/keys`, {
      kind: "read",
      name: "Dashboard",
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("not_found");
  });
});
