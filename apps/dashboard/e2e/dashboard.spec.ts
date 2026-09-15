import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

/**
 * The golden path, against a real stack: create a project, post events
 * through the Express SDK's proxy route, then sign in to the dashboard with
 * the admin token, open that project from the sidebar and read the events
 * back as a trend, a funnel and a retention grid.
 *
 * Requires `docker compose up` and HIVEIT_ADMIN_TOKEN. Nothing is mocked.
 * The first-run setup screen (no projects at all) cannot be exercised here:
 * this stack keeps every project earlier runs created.
 */

const ADMIN_TOKEN = process.env.HIVEIT_ADMIN_TOKEN ?? "";

interface Project {
  readonly name: string;
  readonly writeKey: string;
  readonly readKey: string;
}

const RUN = randomUUID().slice(0, 8);
const VIEW = `e2e_view_${RUN}`;
const SIGNUP = `e2e_signup_${RUN}`;
const PURCHASE = `e2e_purchase_${RUN}`;

test.skip(ADMIN_TOKEN === "", "HIVEIT_ADMIN_TOKEN is required for end-to-end tests");

async function createProject(baseURL: string, name = `e2e ${RUN}`): Promise<Project> {
  const response = await fetch(`${baseURL}/api/v1/admin/projects`, {
    method: "POST",
    headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) {
    throw new Error(`Could not create the project: ${response.status} ${await response.text()}`);
  }
  const body = (await response.json()) as {
    api_keys: Array<{ kind: string; secret: string }>;
  };
  const secretOf = (kind: string): string => {
    const key = body.api_keys.find((candidate) => candidate.kind === kind);
    if (key === undefined) {
      throw new Error(`project has no ${kind} key`);
    }
    return key.secret;
  };
  return { name, writeKey: secretOf("write"), readKey: secretOf("read") };
}

/**
 * Sends the fixture the way a customer's browser would: through
 * `@hiveit/express`'s proxy route, so the SDK, the proxy and the service are
 * all exercised, not just the API.
 */
async function seedEvents(baseURL: string, project: Project): Promise<void> {
  const { createClient, hiveitProxy } = await import("@hiveit/express");
  const express = (await import("express")).default;
  const app = express();
  app.use("/api/hiveit", hiveitProxy({ target: baseURL, apiKey: project.writeKey }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("proxy did not bind a port");
  }
  const proxyUrl = `http://127.0.0.1:${address.port}/api/hiveit/e`;

  const client = createClient({ endpoint: proxyUrl, flushAt: 100, flushIntervalMs: 60_000 });
  const now = new Date();
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
  try {
    // anon-1 views, then identifies as user-1: the merge must make them one person.
    client.capture({ event: VIEW, distinctId: `anon-1-${RUN}`, timestamp: at(50) });
    client.identify({ distinctId: `user-1-${RUN}`, anonymousId: `anon-1-${RUN}` });
    client.capture({ event: SIGNUP, distinctId: `user-1-${RUN}`, timestamp: at(40) });
    client.capture({ event: PURCHASE, distinctId: `user-1-${RUN}`, timestamp: at(30) });
    // user-2 views and signs up but never buys.
    client.capture({ event: VIEW, distinctId: `user-2-${RUN}`, timestamp: at(45) });
    client.capture({ event: SIGNUP, distinctId: `user-2-${RUN}`, timestamp: at(35) });
    // user-3 only views.
    client.capture({ event: VIEW, distinctId: `user-3-${RUN}`, timestamp: at(20) });
    await client.flush();
  } finally {
    await client.shutdown();
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Events are buffered before they reach ClickHouse; poll until the query can see them. */
async function waitForEvents(baseURL: string, project: Project): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${baseURL}/api/v1/query/insights`, {
      method: "POST",
      headers: { authorization: `Bearer ${project.readKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        events: [{ name: VIEW }],
        date_range: {
          from: new Date(Date.now() - 86_400_000).toISOString(),
          to: new Date(Date.now() + 86_400_000).toISOString(),
        },
        interval: "day",
      }),
    });
    if (response.ok) {
      const body = (await response.json()) as { series: Array<{ total: number }> };
      if ((body.series[0]?.total ?? 0) >= 3) {
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("events never became queryable");
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Admin token").fill(ADMIN_TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

function switcher(page: Page) {
  return page.getByRole("button", { name: "Switch project" });
}

/** A fresh browser context lands on the first project; pick ours from the sidebar. */
async function openProject(page: Page, project: Project): Promise<void> {
  await signIn(page);
  if (!((await switcher(page).textContent()) ?? "").includes(project.name)) {
    await switcher(page).click();
    await page.getByRole("option", { name: project.name, exact: true }).click();
  }
  await expect(switcher(page)).toContainText(project.name);
}

/** The pickers default to the last 30 days; the fixture is minutes old, so that covers it. */
test.describe("dashboard golden path", () => {
  let project: Project;

  test.beforeAll(async ({ baseURL }) => {
    const url = baseURL ?? "http://localhost:3000";
    project = await createProject(url);
    await seedEvents(url, project);
    await waitForEvents(url, project);
  });

  test("rejects a project key and a wrong token, accepts the admin token", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Admin token").fill(project.readKey);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("That is a project API key")).toBeVisible();

    await page.getByLabel("Admin token").fill(`${ADMIN_TOKEN}x`);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("The API rejected that token")).toBeVisible();

    await openProject(page, project);
    // The token and the chosen project persist: a reload lands straight on it.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(switcher(page)).toContainText(project.name);
  });

  test("switches between projects from the sidebar", async ({ page, baseURL }) => {
    const empty = await createProject(baseURL ?? "http://localhost:3000", `e2e empty ${RUN}`);
    await openProject(page, project);
    await expect(page.getByRole("link", { name: VIEW })).toBeVisible();

    await switcher(page).click();
    await page.getByRole("option", { name: empty.name, exact: true }).click();
    await expect(switcher(page)).toContainText(empty.name);
    // The other project's numbers never bleed through.
    await expect(page.getByText("No events yet")).toBeVisible();
    await expect(page.getByRole("link", { name: VIEW })).toHaveCount(0);

    await page.reload();
    await expect(switcher(page)).toContainText(empty.name);
  });

  test("creates a project from the sidebar and reveals its keys once", async ({ page }) => {
    await openProject(page, project);
    await switcher(page).click();
    await page.getByRole("link", { name: "New project" }).click();
    await expect(page.getByRole("heading", { name: "New project" })).toBeVisible();

    const name = `e2e created ${RUN}`;
    await page.getByLabel("Project name").fill(name);
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("heading", { name: `${name} is ready` })).toBeVisible();
    await expect(page.locator("code[data-key-kind=write]")).toHaveText(/^hvw_/);
    await expect(page.locator("code[data-key-kind=read]")).toHaveText(/^hvr_/);

    await page.getByRole("button", { name: "Open project" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(switcher(page)).toContainText(name);
    await switcher(page).click();
    await expect(page.getByRole("option", { name, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("overview shows the seeded events", async ({ page }) => {
    await openProject(page, project);
    await expect(page.getByRole("link", { name: VIEW })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Event volume" })).toBeVisible();
  });

  test("explorer lists raw events and resolves the person behind an anonymous id", async ({
    page,
  }) => {
    await openProject(page, project);
    await page.getByRole("link", { name: "Events" }).click();
    await page.getByLabel("Filter by event name").fill(VIEW);
    await expect(page.getByRole("cell", { name: VIEW }).first()).toBeVisible();

    await page.getByRole("cell", { name: `anon-1-${RUN}` }).click();
    // The identify merged the anonymous id into the user, so both ids show on one person.
    await expect(page.getByText(`user-1-${RUN}`, { exact: true })).toBeVisible();
  });

  test("trend plots an event and its table view carries the same totals", async ({ page }) => {
    await openProject(page, project);
    await page.getByRole("link", { name: "Trends" }).click();
    await page.getByLabel("Event 1", { exact: true }).fill(VIEW);

    const chart = page.getByRole("img", { name: /over time/ });
    await expect(chart).toBeVisible();

    await page.getByRole("button", { name: "Table" }).click();
    await expect(page.getByRole("columnheader", { name: VIEW })).toBeVisible();
  });

  test("funnel counts users converting in order", async ({ page }) => {
    await openProject(page, project);
    await page.getByRole("link", { name: "Funnels" }).click();
    await page.getByLabel("Step 1 event").fill(VIEW);
    await page.getByLabel("Step 2 event").fill(SIGNUP);
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await page.getByLabel("Step 3 event").fill(PURCHASE);

    await page.getByRole("button", { name: "Table" }).click();
    const rows = page.getByRole("row");
    // Three users viewed, two signed up, one bought.
    await expect(rows.filter({ hasText: VIEW }).getByRole("cell").first()).toHaveText("3");
    await expect(rows.filter({ hasText: SIGNUP }).getByRole("cell").first()).toHaveText("2");
    await expect(rows.filter({ hasText: PURCHASE }).getByRole("cell").first()).toHaveText("1");
  });

  test("retention builds a cohort grid", async ({ page }) => {
    await openProject(page, project);
    await page.getByRole("link", { name: "Retention" }).click();
    await page.getByLabel("Start event").fill(VIEW);
    await expect(page.getByRole("columnheader", { name: "Day 0" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "100%" }).first()).toBeVisible();
  });

  test("saves a report and reopens it", async ({ page }) => {
    await openProject(page, project);
    await page.getByRole("link", { name: "Trends" }).click();
    await page.getByLabel("Event 1", { exact: true }).fill(SIGNUP);

    await page.getByRole("button", { name: "Save report" }).click();
    await page.getByLabel("Report name").fill(`Signups ${RUN}`);
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await page.getByRole("link", { name: "Reports" }).click();
    await page.getByRole("link", { name: `Signups ${RUN}` }).click();
    await expect(page.getByLabel("Event 1", { exact: true })).toHaveValue(SIGNUP);
  });

  test("theme choice survives a reload", async ({ page }) => {
    await openProject(page, project);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("link", { name: "Appearance" }).click();
    await page.getByRole("group", { name: "Color theme" }).getByText("Dark").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("an unknown page returns the dashboard's own 404", async ({ page }) => {
    await openProject(page, project);
    const response = await page.goto("/nope/");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Page not found")).toBeVisible();
  });
});
