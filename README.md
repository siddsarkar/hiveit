<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-dark.svg">
    <img alt="hiveit" src="assets/brand/logo.svg" width="360">
  </picture>
</p>

<p align="center">
  <strong>Self-hosted product analytics. One Docker container, one line in your backend.</strong>
</p>

<p align="center">
  <a href="https://github.com/siddsarkar/hiveit/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/siddsarkar/hiveit/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/@hiveit/core"><img alt="npm" src="https://img.shields.io/npm/v/@hiveit/core?label=%40hiveit%2Fcore"></a>
  <a href="https://github.com/siddsarkar/hiveit/pkgs/container/hiveit"><img alt="Image" src="https://img.shields.io/github/v/tag/siddsarkar/hiveit?label=image&sort=semver"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#sdks">SDKs</a> ·
  <a href="#dashboard">Dashboard</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

hiveit is product analytics you run yourself. Your app sends explicit events
(`track("signup", {...})`) through a route mounted in your own backend, they land in
ClickHouse on your infrastructure, and they come back as trends, funnels and retention. No
third-party service, no data leaving your network, no ad blocker in the way.

- **One container.** The API, the dashboard and the migrations ship in one image. Add
  Postgres and ClickHouse and you have the whole stack; `docker compose up` does it.
- **One line in your backend.** A proxy route in Express or Next.js forwards browser events
  from your own domain, so there is no CORS and no blocked third-party host. The write key
  never reaches the browser.
- **Trends, funnels, retention.** Counts or unique users over time with breakdowns and
  filters, ordered funnels with a conversion window, and cohort retention grids. All three
  count people, not ids.
- **Identity that cannot merge two real users.** Anonymous history folds into the
  identified person on `identify`; two identified persons are never merged, because there
  is no undo for that.
- **SDKs for Node, Express, Next.js and the browser**, held to the service by contract
  tests. `@hiveit/core` has zero dependencies.
- **Boring operations.** Expand-only migrations applied on boot, `/health`, `/ready`,
  Prometheus metrics, graceful shutdown that flushes the write buffer, rate limits per key.
- **Maintained by a pipeline, not a hero.** An autonomous loop opens pull requests against
  tickets and a strict gate decides; a person merges. It never merges on its own.

## Quick start

Requirements: Docker with Compose v2. The stack runs from the published image
`ghcr.io/siddsarkar/hiveit` (amd64 and arm64); nothing is cloned or built.

```sh
mkdir hiveit && cd hiveit
curl -fsSLO https://raw.githubusercontent.com/siddsarkar/hiveit/main/deploy/compose.yaml
curl -fsSL  https://raw.githubusercontent.com/siddsarkar/hiveit/main/deploy/.env.example -o .env
# set HIVEIT_ADMIN_TOKEN, POSTGRES_PASSWORD and CLICKHOUSE_PASSWORD in .env: openssl rand -hex 32
docker compose up -d
```

Open `http://localhost:3000`. The same origin serves the JSON API and the dashboard, so
there is no second service and no CORS to configure. Migrations run automatically on boot.
Upgrade with `docker compose pull && docker compose up -d`; pin a version with
`HIVEIT_IMAGE=ghcr.io/siddsarkar/hiveit:1.0.0` in `.env`. [`deploy/README.md`](deploy/README.md)
lists the image tags.

Create a project and get its keys (the secrets are shown once):

```sh
curl -s -X POST http://localhost:3000/api/v1/admin/projects \
  -H "Authorization: Bearer $HIVEIT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"My app"}'
```

Send an event with the **write key** (`hvw_...`) and query it with the **read key**
(`hvr_...`):

```sh
curl -s -X POST http://localhost:3000/e \
  -H "Authorization: Bearer hvw_..." -H "Content-Type: application/json" \
  -d '{ "events": [{ "event_id": "6f1c2d3e-4b5a-4c6d-8e7f-90a1b2c3d4e5", "event": "signup",
                     "distinct_id": "user-42", "timestamp": "2026-09-10T12:00:00Z",
                     "properties": { "plan": "pro" } }],
        "sdk": { "name": "curl", "version": "0" } }'

curl -s -X POST http://localhost:3000/api/v1/query/insights \
  -H "Authorization: Bearer hvr_..." -H "Content-Type: application/json" \
  -d '{ "events": [{ "name": "signup" }], "interval": "day", "measure": "unique_users",
        "date_range": { "from": "2026-09-01T00:00:00Z", "to": "2026-10-01T00:00:00Z" },
        "breakdown": { "property": "plan" } }'
```

Events are deduplicated by `event_id`, so retries are safe. `pnpm smoke` runs exactly this
flow against a running stack and checks that re-sending a batch does not double count.

## SDKs

```sh
npm install @hiveit/express   # or @hiveit/next, @hiveit/browser, @hiveit/core
```

| Package | For |
| --- | --- |
| [`@hiveit/core`](packages/core) | The client every adapter wraps. Zero dependencies, isomorphic: batching, retries with back-off, a bounded offline queue, `identify`/`alias`/`reset`. |
| [`@hiveit/express`](packages/express) | `req.hiveit` on every request, plus the browser proxy route. |
| [`@hiveit/next`](packages/next) | App Router proxy route, `<HiveitProvider>`, `useAnalytics()`, a server client. |
| [`@hiveit/browser`](packages/browser) | Anonymous ids, pageviews, optional click autocapture. Also a `<script>` build. |

The one line in your backend, with Express:

```ts
import { createClient, hiveit, hiveitProxy } from "@hiveit/express";

const client = createClient({ endpoint: "http://hiveit:3000/e", apiKey: process.env.HIVEIT_WRITE_KEY });
app.use("/api/hiveit", hiveitProxy({ target: "http://hiveit:3000", apiKey: process.env.HIVEIT_WRITE_KEY }));
app.use(hiveit({ client, distinctId: (req) => req.user?.id }));

app.post("/orders", (req, res) => {
  req.hiveit.track("order_placed", { total: 4200 });
  res.sendStatus(201);
});
```

On Next.js the same two pieces are a route handler and a provider:

```tsx
// app/api/hiveit/e/route.ts
export const { POST } = createHiveitRoute({ target: process.env.HIVEIT_URL, apiKey: process.env.HIVEIT_WRITE_KEY });

// app/layout.tsx
<HiveitProvider endpoint="/api/hiveit/e" autocapture>{children}</HiveitProvider>
```

And in the browser, with or without a bundler:

```html
<script src="https://cdn.jsdelivr.net/npm/@hiveit/browser@1/dist/hiveit.iife.js"
        data-endpoint="/api/hiveit/e" data-autocapture></script>
```

Browsers send events to `/api/hiveit/e` on your own domain and the proxy attaches the write
key. The browser SDK strips query strings and hashes from every captured URL, never reads
what a user typed, and `data-hiveit-no-capture` excludes any subtree.
[`examples/with-nextjs`](examples/with-nextjs) is a complete App Router app wired this way.

Identity is two calls:

```ts
user.track("page_view");                  // sent under the anonymous id
user.identify("user-42", { plan: "pro" }); // folds the anonymous history into user-42
client.alias({ distinctId: "user-42", alias: "legacy-7" });
```

## Dashboard

The dashboard is served by the API container from its own origin. Sign in once with the
admin token, create the first project, and every project is one pick away in the sidebar.

- **Overview** leads with the busiest events and their volume.
- **Trends** plots counts or unique users over time, with breakdowns and property filters.
- **Funnels** shows how many users complete steps in order inside a conversion window.
- **Retention** draws the cohort grid.
- **Events** is the raw stream, and resolves the person behind any distinct id.
- **Reports** stores queries by name so a team shares the same definitions.

Every chart has a table view holding the same numbers, and light and dark themes are both
first-class. To host it somewhere else, build it (`pnpm --filter @hiveit/dashboard build`),
serve `apps/dashboard/out`, and set `HIVEIT_CORS_ORIGINS` on the API.

## How it works

```
browser ──▶ your app (/api/hiveit/e, proxy adds the write key) ──▶ hiveit /e
server  ──▶ @hiveit/core ────────────────────────────────────────▶ hiveit /e
                                                                     │
                                            $identify / $create_alias ─▶ Postgres (persons, ids)
                                            everything else ──▶ in-memory buffer ──▶ ClickHouse
                                                                     │
dashboard / read key ◀── /api/v1/query/{insights,funnels,retention} ◀┘
```

- `/e` answers `202` once a batch is buffered and flushes to ClickHouse every second. A
  crash between the two loses at most one flush interval; the SDKs retry and the store
  deduplicates, so the trade is bounded loss for ingestion latency.
- Persons and their distinct ids live in Postgres, the source of truth, and are mirrored
  into ClickHouse every few seconds so `unique_users` counts people across an anonymous
  visit and the later login.
- Write keys are public and can only append events to one project. Read keys and the admin
  token are secrets; `/e` never accepts the admin token.
- Migrations for both stores run on boot and are expand-only, so an old and a new version
  can overlap during a deploy and a rollback is a `docker compose` command.

## Documentation

The documentation site is built from [`apps/docs`](apps/docs/src/content/docs):

- [Install](apps/docs/src/content/docs/install.mdx) and the [quick start](apps/docs/src/content/docs/quick-start.mdx)
- SDK guides: [core](apps/docs/src/content/docs/sdks/core.mdx), [Express](apps/docs/src/content/docs/sdks/express.mdx), [Next.js](apps/docs/src/content/docs/sdks/next.mdx), [browser](apps/docs/src/content/docs/sdks/browser.mdx)
- Concepts: [queries](apps/docs/src/content/docs/concepts/queries.mdx), [identity](apps/docs/src/content/docs/concepts/identity.mdx), [the dashboard](apps/docs/src/content/docs/concepts/dashboard.mdx)
- Reference: [HTTP API](apps/docs/src/content/docs/reference/http-api.mdx), [configuration](apps/docs/src/content/docs/reference/configuration.mdx), [operations](apps/docs/src/content/docs/reference/operations.mdx)
- Project: [development](apps/docs/src/content/docs/project/development.mdx), [releasing](apps/docs/src/content/docs/project/releasing.mdx), [the autonomous loop](apps/docs/src/content/docs/project/autonomous-loop.mdx)

## Development

Requirements: Node >= 24, pnpm 11 (`corepack enable`), Docker.

```sh
pnpm install
docker compose up -d postgres clickhouse
cp .env.example .env                  # localhost URLs are already in there
pnpm --filter @hiveit/api dev         # http://localhost:3000, restarts on change
pnpm --filter @hiveit/dashboard dev   # http://localhost:3001, calls the API above
pnpm --filter @hiveit/docs dev        # http://localhost:3002, the documentation site

pnpm check                            # lint + typecheck + migration lint + tests + build + bundle
```

A dashboard dev server on :3001 needs `HIVEIT_CORS_ORIGINS=http://localhost:3001` on the
API and `NEXT_PUBLIC_HIVEIT_API_BASE=http://localhost:3000` for the dashboard. Integration
tests (`pnpm test:integration`) run against the real databases and refuse to start without
`HIVEIT_TEST_POSTGRES_URL` and `HIVEIT_TEST_CLICKHOUSE_URL`; the end-to-end suite
(`pnpm --filter @hiveit/dashboard test:e2e`) needs a running stack in `HIVEIT_URL`.

Stack: pnpm workspaces + Turborepo, TypeScript 7, Fastify 5, Zod 4, Postgres 18,
ClickHouse 26.8, Next.js 16 + React 19 + Tailwind 4, Vitest 5, Playwright, Biome, tsdown.
[AGENTS.md](AGENTS.md) is the operating manual: layout, conventions, what needs a ticket.

### The autonomous loop

The repository is meant to be maintained by an agent, and the safety comes from the
pipeline being strict rather than the agent being clever. One tick takes a Ready ticket,
refuses it unless it has testable acceptance criteria, cuts a worktree, runs Claude Code
non-interactively with a dollar budget and no network, runs the gate itself (`pnpm check`,
the migration linter, the blast-radius policy), opens a pull request, and has a second
model review it. It never merges. Try it without anything leaving your machine:

```sh
HIVEIT_AGENT_MODE=local HIVEIT_AGENT_TICKETS_DIR=apps/agent/examples/tickets \
HIVEIT_AGENT_REPO_DIR=$(pwd) node apps/agent/src/cli.ts tick
```

## Contributing

Pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) is the checklist from a
branch to `main`: every merge releases, so it is stricter than most. Bug reports and feature
requests have [issue templates](https://github.com/siddsarkar/hiveit/issues/new/choose).
Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

Found a security problem? Please read [SECURITY.md](SECURITY.md) and report it privately.

## License

[MIT](LICENSE) © Siddhartha Sarkar
