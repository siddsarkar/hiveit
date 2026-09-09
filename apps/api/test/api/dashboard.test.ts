import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isApiPath, resolveDashboardDir } from "../../src/plugins/dashboard.ts";
import { buildTestApp, type TestContext } from "./helpers.ts";

const contexts: TestContext[] = [];
const directories: string[] = [];

async function exportDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "hiveit-dashboard-"));
  directories.push(dir);
  await mkdir(join(dir, "explorer"), { recursive: true });
  await mkdir(join(dir, "_next", "static", "chunks"), { recursive: true });
  await writeFile(join(dir, "index.html"), "<!doctype html><title>home</title>");
  await writeFile(join(dir, "404.html"), "<!doctype html><title>missing</title>");
  await writeFile(join(dir, "explorer", "index.html"), "<!doctype html><title>explorer</title>");
  await writeFile(join(dir, "_next", "static", "chunks", "app.js"), "console.log(1)");
  return dir;
}

afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("dashboard serving", () => {
  it("serves the export from the API origin with page-appropriate caching", async () => {
    const dir = await exportDir();
    const context = await buildTestApp({ env: { HIVEIT_DASHBOARD_DIR: dir } });
    contexts.push(context);

    const home = await context.app.inject({ method: "GET", url: "/" });
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain("<title>home</title>");
    expect(home.headers["cache-control"]).toBe("no-cache");
    expect(home.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(home.headers["content-security-policy"]).toContain("frame-ancestors 'none'");

    const page = await context.app.inject({ method: "GET", url: "/explorer/" });
    expect(page.body).toContain("<title>explorer</title>");
    const redirect = await context.app.inject({ method: "GET", url: "/explorer" });
    expect(redirect.statusCode).toBe(301);
    expect(redirect.headers.location).toBe("/explorer/");

    const asset = await context.app.inject({ method: "GET", url: "/_next/static/chunks/app.js" });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("returns the export's 404 page for unknown pages but JSON for unknown API routes", async () => {
    const dir = await exportDir();
    const context = await buildTestApp({ env: { HIVEIT_DASHBOARD_DIR: dir } });
    contexts.push(context);

    const page = await context.app.inject({ method: "GET", url: "/nope/" });
    expect(page.statusCode).toBe(404);
    expect(page.body).toContain("<title>missing</title>");

    const api = await context.app.inject({ method: "GET", url: "/api/v1/nope" });
    expect(api.statusCode).toBe(404);
    expect(api.json().error.code).toBe("not_found");

    const post = await context.app.inject({ method: "POST", url: "/anything" });
    expect(post.json().error.code).toBe("not_found");
  });

  it("keeps API routes ahead of the wildcard and runs without a dashboard", async () => {
    const dir = await exportDir();
    const context = await buildTestApp({ env: { HIVEIT_DASHBOARD_DIR: dir } });
    contexts.push(context);
    expect((await context.app.inject({ method: "GET", url: "/health" })).json()).toEqual({
      status: "ok",
    });

    const apiOnly = await buildTestApp();
    contexts.push(apiOnly);
    const home = await apiOnly.app.inject({ method: "GET", url: "/" });
    expect(home.statusCode).toBe(404);
    expect(home.json().error.code).toBe("not_found");
    expect(home.headers["content-security-policy"]).toBeUndefined();
  });

  it("refuses to start with a missing or unbuilt directory", async () => {
    await expect(
      buildTestApp({ env: { HIVEIT_DASHBOARD_DIR: join(tmpdir(), "does-not-exist") } }),
    ).rejects.toThrow(/does not exist/);
    const empty = await mkdtemp(join(tmpdir(), "hiveit-empty-"));
    directories.push(empty);
    expect(() => resolveDashboardDir(empty)).toThrow(/no index.html/);
  });

  it("classifies API paths", () => {
    expect(isApiPath("/api/v1/events?limit=1")).toBe(true);
    expect(isApiPath("/e")).toBe(true);
    expect(isApiPath("/metrics")).toBe(true);
    expect(isApiPath("/explorer/")).toBe(false);
    expect(isApiPath("/events")).toBe(false);
  });
});

describe("CORS", () => {
  it("is off by default and allows configured origins with bearer auth", async () => {
    const closed = await buildTestApp();
    contexts.push(closed);
    const blocked = await closed.app.inject({
      method: "OPTIONS",
      url: "/api/v1/events",
      headers: { origin: "http://localhost:3001", "access-control-request-method": "GET" },
    });
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();

    const open = await buildTestApp({
      env: { HIVEIT_CORS_ORIGINS: "http://localhost:3001" },
    });
    contexts.push(open);
    const preflight = await open.app.inject({
      method: "OPTIONS",
      url: "/api/v1/events",
      headers: {
        origin: "http://localhost:3001",
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization",
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("http://localhost:3001");
    expect(preflight.headers["access-control-allow-headers"]).toContain("authorization");

    const other = await open.app.inject({
      method: "OPTIONS",
      url: "/api/v1/events",
      headers: { origin: "https://evil.example", "access-control-request-method": "GET" },
    });
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
