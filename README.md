# hiveit

Self-hosted product analytics. One Docker container, one line in your backend.

Explicit events (`track("signup", {...})`) flow through a route you mount in your own app,
land in ClickHouse, and come back as insights. No third-party services, no data leaving
your infrastructure.

**Status:** usable end to end. The service (ingestion, storage, trends, funnels,
retention, identity merging, saved reports, auth, admin and operations endpoints), the
dashboard, four SDKs (`@hiveit/core`, `@hiveit/express`, `@hiveit/next`, `@hiveit/browser`)
and the autonomous agent loop that maintains the repository are all in place. The loop
runs in dry-run mode: it opens pull requests and never merges. See the roadmap in
[AGENTS.md](AGENTS.md).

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
`HIVEIT_IMAGE=ghcr.io/siddsarkar/hiveit:1.0.0` in `.env`. `deploy/README.md` lists the
image tags. To build the image from a checkout instead, `cp .env.example .env` at the
repository root and `docker compose up -d --build`.

Create a project and get its keys (the secrets are shown once):

```sh
curl -s -X POST http://localhost:3000/api/v1/admin/projects \
  -H "Authorization: Bearer $HIVEIT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"My app"}'
```

Send events with the **write key** (`hvw_...`):

```sh
curl -s -X POST http://localhost:3000/e \
  -H "Authorization: Bearer hvw_..." \
  -H "Content-Type: application/json" \
  -d '{
    "events": [
      { "event_id": "6f1c2d3e-4b5a-4c6d-8e7f-90a1b2c3d4e5", "event": "signup",
        "distinct_id": "user-42", "timestamp": "2026-09-10T12:00:00Z",
        "properties": { "plan": "pro" } }
    ],
    "sdk": { "name": "curl", "version": "0" }
  }'
```

Query with the **read key** (`hvr_...`):

```sh
curl -s -X POST http://localhost:3000/api/v1/query/insights \
  -H "Authorization: Bearer hvr_..." \
  -H "Content-Type: application/json" \
  -d '{
    "events": [{ "name": "signup" }],
    "date_range": { "from": "2026-09-01T00:00:00Z", "to": "2026-10-01T00:00:00Z" },
    "interval": "day",
    "measure": "unique_users",
    "breakdown": { "property": "plan" },
    "filters": [{ "property": "country", "operator": "eq", "value": "DE" }]
  }'
```

`pnpm smoke` runs exactly this flow against the running stack and checks that re-sending a
batch does not double count.

## Dashboard

The dashboard is a static Next.js export the API container serves from its own origin. You
sign in once with the **admin token** (`HIVEIT_ADMIN_TOKEN`), which stays in your browser.
On a fresh instance it walks you through creating the first project and shows that
project's keys once; after that every project is one pick away in the sidebar, and
**New project** lives in the same menu:

- **Overview** leads with the busiest events and their volume.
- **Trends** plots counts or unique users over time, with breakdowns and property filters.
- **Funnels** shows how many users complete steps in order inside a conversion window.
- **Retention** draws the cohort grid.
- **Events** is the raw stream, and resolves the person behind any distinct id.
- **Reports** stores queries by name so a team shares the same definitions.

Every chart has a table view holding the same numbers, so nothing is only reachable by
hovering, and light and dark themes are both first-class.

To host the dashboard somewhere else, build it (`pnpm --filter @hiveit/dashboard build`),
serve `apps/dashboard/out`, and set `HIVEIT_CORS_ORIGINS` on the API to that origin.

## SDKs

```sh
npm install @hiveit/express   # or @hiveit/next, @hiveit/browser, @hiveit/core
```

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

`examples/with-nextjs` is a complete App Router app wired this way, including a server action
that tracks from the server; it runs against the compose stack with one write key.

And in the browser, with or without a bundler:

```html
<script src="https://cdn.jsdelivr.net/npm/@hiveit/browser@1/dist/hiveit.iife.js"
        data-endpoint="/api/hiveit/e" data-autocapture></script>
```

Browsers send events to `/api/hiveit/e` on your own domain (no CORS, no ad-blocked
third-party host) and the proxy attaches the write key. `@hiveit/core` is the
zero-dependency client underneath: batching, retries with back-off, a bounded offline queue,
and `identify`/`alias`/`reset` semantics.

| Package | For |
| --- | --- |
| `@hiveit/core` | The client every adapter wraps. Zero dependencies, isomorphic. |
| `@hiveit/express` | `req.hiveit` on every request, plus the browser proxy route. |
| `@hiveit/next` | App Router proxy route, `<HiveitProvider>`, `useAnalytics()`, a server client. |
| `@hiveit/browser` | Anonymous ids, pageviews, optional click autocapture. Also a `<script>` build. |

`@hiveit/browser` adds page context to every event (`$current_url`, `$referrer`, campaign
parameters, viewport) with the query string and hash stripped, because those routinely carry
tokens. Autocapture never reads what a user typed, and `data-hiveit-no-capture` excludes any
subtree.

Every SDK is held to the service by contract tests (`apps/api/test/contract`): a scripted
scenario must produce the pinned wire payload, and the real HTTP service must store exactly
what that payload describes. The `<script>` build gets its own check, which runs the built
bundle in a bare global scope, because that is the one artefact no other test imports.

## Identity

Events carry a `distinct_id`: an anonymous id the browser generated, or your user id once
you know it. `identify` links the two so the anonymous history belongs to the user:

```ts
user.track("page_view"); // sent under the anonymous id
user.identify("user-42", { plan: "pro" }); // merges the anonymous history into user-42
client.alias({ distinctId: "user-42", alias: "legacy-7" }); // another id for the same person
```

On the wire these are the reserved events `$identify` (`$anon_distinct_id`, `$set`) and
`$create_alias` (`$alias`). The service keeps persons and their distinct ids in Postgres and
applies one hard rule: an anonymous history can be folded into an identified person, but
two identified persons are never merged, because that is how two real people end up as one
and there is no undo. Such a request is accepted, applied as far as it is safe (properties
are still set) and logged as refused.

`unique_users` counts persons: every distinct id an event was sent under resolves to its
person through a mapping the service mirrors into ClickHouse every few seconds
(`HIVEIT_IDENTITY_MIRROR_POLL_MS`), so a merge shows up in queries within one poll.
`GET /api/v1/persons?distinct_id=...` returns the person behind any id.

## The autonomous loop

The repository is meant to be maintained by an agent, and the safety comes from the
pipeline being strict rather than the agent being clever. `apps/agent` is that pipeline.
One tick takes the Ready tickets in priority order and, for each: refuses it unless it has
acceptance criteria written as testable statements; cuts a fresh git worktree; runs Claude
Code non-interactively as the author (tests first, then implementation, a hard dollar
budget, no push, no `gh`, no network); runs the gate itself rather than believing the model
(`pnpm check`, the migration linter, the blast-radius policy); commits, pushes and opens a
pull request; then runs a second, independent model with a review rubric and read-only
tools, whose structured verdict decides whether the author gets a rework round. Two rounds,
then the ticket is Blocked with the PR left open for a person. Anything red at any step
blocks the ticket with what was tried.

It never merges. `HIVEIT_AGENT_PAUSED=true` stops the next tick. A per-ticket and a
per-day cost cap stop runaway spend, and `pnpm --filter @hiveit/agent digest` renders the
day's outcomes for Slack.

The gate the agent cannot argue with lives in `tooling/gate`, a protected path:

- **Migration linter.** Every migration must be expand-only: dropping, renaming, retyping,
  adding `NOT NULL` without a default, validating a constraint immediately, truncating or
  mutating rows needs an explicit `-- hiveit-migration: allow <rule> because <reason>`
  marker, and a person. ClickHouse files hold one statement that is safe to run twice.
  A migration already on `main` can never be edited or deleted.
- **Blast radius.** A PR from the agent may change at most 30 files and 2000 lines, and may
  not touch migrations, SDK public APIs, CI, the agent's own code and prompts, `AGENTS.md`,
  coverage ratchets, dependencies, the container files, auth or API keys. Those need a
  ticket tagged `pipeline:restricted`, which the loop skips and a person handles.

Try it on your own machine without anything leaving it:

```sh
HIVEIT_AGENT_MODE=local HIVEIT_AGENT_TICKETS_DIR=apps/agent/examples/tickets \
HIVEIT_AGENT_REPO_DIR=$(pwd) node apps/agent/src/cli.ts tick
```

Turn it on for real by setting the repository variable `HIVEIT_AGENT_ENABLED=true` and the
secrets named in `.github/workflows/agent.yml`; it then runs one dry-run tick an hour
against a Notion board. `apps/agent/docs/ticket-template.md` says what a ticket must look
like.

## HTTP API

All bodies are JSON. Errors share one shape:

```json
{ "error": { "code": "validation_error", "message": "...", "details": [...] }, "request_id": "..." }
```

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/e` | write key | Ingest a batch (1..500 events by default). Returns `202 { accepted }`. |
| POST | `/api/v1/query/insights` | read key | Event counts or unique users (persons) over time, with breakdown and filters. |
| POST | `/api/v1/query/funnels` | read key | Ordered funnel: users reaching each step in sequence within a conversion window. |
| POST | `/api/v1/query/retention` | read key | Cohort grid: users who did the start event per period and returned in later periods. |
| GET | `/api/v1/persons?distinct_id=` | read key | The person behind a distinct id: all its ids, properties, identified flag. |
| GET | `/api/v1/events?event=&distinct_id=&before=&limit=` | read key | Recent raw events, newest first, with a `next_before` cursor. |
| GET | `/api/v1/events/names?days=` | read key | Event names seen recently, with counts, for building queries. |
| GET/POST | `/api/v1/reports` | read key | Saved reports (`kind`: insights, funnel, retention; `spec` validated per kind). |
| GET/PUT/DELETE | `/api/v1/reports/:id` | read key | One saved report. |
| POST | `/api/v1/admin/projects` | admin token | Create a project with one write and one read key. |
| GET | `/api/v1/admin/projects` | admin token | List projects. |
| GET | `/api/v1/admin/projects/:project_id/keys` | admin token | List keys (no secrets). |
| POST | `/api/v1/admin/projects/:project_id/keys` | admin token | Issue a key (`{ kind, name }`). |
| DELETE | `/api/v1/admin/keys/:key_id` | admin token | Revoke a key. Takes effect immediately. |
| GET | `/health` | none | Liveness. |
| GET | `/ready` | none | Readiness: Postgres and ClickHouse reachable. |
| GET | `/metrics` | none | Prometheus metrics (`hiveit_*`). Expose only on a private network. |

Keys go in `Authorization: Bearer <key>`. Write keys are public (they may ship in a
browser bundle); read keys and the admin token are secrets. Every "read key" endpoint also
accepts the admin token together with an `X-Hiveit-Project: <project id>` header, which is
how the dashboard reads whichever project is open; `/e` never accepts the admin token.

Ingestion semantics: events are deduplicated by `event_id` (client-generated UUID), so
retries are safe. `timestamp` defaults to server receive time; timestamps more than five
minutes in the future are replaced by it. `$identify` and `$create_alias` are applied in
Postgres before the batch is buffered, so a failed batch can be re-sent as is. Requests are
rate limited per key (3000/minute by default: a proxy route funnels a whole site through
one key) and answered with `503` + `Retry-After` when the write buffer is full. Both are
meant to be retried.

Insights semantics: `date_range.to` is exclusive, buckets are UTC (weeks start on Monday),
every bucket in the range is returned (zero-filled). Breakdowns return the most frequent
values (default 25, max 100); property values that are not strings are rendered as their
JSON text, missing ones as `""`.

Funnels count persons: a user converts by doing the steps in order (other events in between
are fine) with the last step inside `conversion_window` (default 7 days, max 90) of the
first. Each step may carry its own property filters. Retention groups users into cohorts by
the period they did `start_event` in and counts how many did `return_event` (default: the
same event) 0, 1, ... `periods - 1` periods later; return events are scanned past
`date_range.to` so the last cohorts are complete. All three query types resolve distinct ids
to persons, so an anonymous visit and the later login count as one user.

```sh
curl -s -X POST http://localhost:3000/api/v1/query/funnels \
  -H "Authorization: Bearer hvr_..." -H "Content-Type: application/json" \
  -d '{ "steps": [{ "name": "page_view" }, { "name": "signup" }, { "name": "purchase" }],
        "date_range": { "from": "2026-09-01T00:00:00Z", "to": "2026-10-01T00:00:00Z" },
        "conversion_window": { "value": 3, "unit": "day" } }'

curl -s -X POST http://localhost:3000/api/v1/query/retention \
  -H "Authorization: Bearer hvr_..." -H "Content-Type: application/json" \
  -d '{ "start_event": { "name": "signup" }, "return_event": { "name": "page_view" },
        "date_range": { "from": "2026-09-01T00:00:00Z", "to": "2026-10-01T00:00:00Z" },
        "interval": "week", "periods": 8 }'
```

## Configuration

Everything is an environment variable; `.env.example` lists the ones you typically set.

| Variable | Default | Notes |
| --- | --- | --- |
| `HIVEIT_ADMIN_TOKEN` | required | >= 32 chars. Guards `/api/v1/admin/*`. |
| `HIVEIT_POSTGRES_URL` | required | `postgres://user:pass@host:5432/db` |
| `HIVEIT_CLICKHOUSE_URL` | required | HTTP interface, e.g. `http://clickhouse:8123` |
| `HIVEIT_CLICKHOUSE_USER` / `_PASSWORD` / `_DATABASE` | `default` / `` / `hiveit` | Database is created if missing. |
| `HIVEIT_HOST` / `HIVEIT_PORT` | `0.0.0.0` / `3000` | |
| `HIVEIT_LOG_LEVEL` / `HIVEIT_LOG_PRETTY` | `info` / `false` | Pretty logs need the dev dependencies. |
| `HIVEIT_TRUST_PROXY` | `false` | Set `true` behind a reverse proxy so client IPs are right. |
| `HIVEIT_INGEST_MAX_EVENTS_PER_REQUEST` | `500` | |
| `HIVEIT_INGEST_FLUSH_INTERVAL_MS` / `_FLUSH_BATCH_SIZE` | `1000` / `1000` | Buffer flush cadence. |
| `HIVEIT_INGEST_MAX_BUFFERED_EVENTS` | `100000` | Beyond this, `/e` answers 503. |
| `HIVEIT_IDENTITY_MIRROR_POLL_MS` / `_OVERLAP_MS` | `5000` / `60000` | How often the person mapping is copied to ClickHouse, and how far back each pass re-reads. |
| `HIVEIT_RATE_LIMIT_MAX` / `_WINDOW_MS` | `3000` / `60000` | Per key (or IP without a key). |
| `HIVEIT_DASHBOARD_DIR` | set in the image | Static export to serve. Unset it to run the API alone. |
| `HIVEIT_CORS_ORIGINS` | none | Comma-separated browser origins allowed to call the API directly. Only needed when the dashboard is hosted elsewhere. |
| `HIVEIT_API_KEY_CACHE_TTL_MS` | `60000` | Key lookups are cached; revocation invalidates immediately in-process. |

## Operations

- **Migrations** run on boot for both stores and are recorded with checksums; an edited,
  already-applied migration fails startup on purpose.
- **Shutdown** (`SIGTERM`/`SIGINT`) stops accepting requests, flushes the write buffer
  (bounded retries), then closes connections. Events that still cannot be written are
  counted in `hiveit_ingest_events_dropped_total` and logged.
- **Durability model**: `/e` answers `202` once the batch is buffered in memory. A crash
  between `202` and the ClickHouse write loses at most one flush interval of events; the
  SDKs retry on failure and the store deduplicates, so the trade is bounded loss for
  ingestion latency.
- **Single instance**: ClickHouse migrations and the identity mirror assume one API process.
  The mirror resyncs the whole mapping on boot (one row per known distinct id) and is
  eventually consistent within one poll interval; Postgres is the source of truth.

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
HIVEIT_TEST_POSTGRES_URL=postgres://hiveit:hiveit@localhost:5433/hiveit \
HIVEIT_TEST_CLICKHOUSE_URL=http://hiveit:hiveit@localhost:8123 \
pnpm test:integration                 # adapters against the real databases

# End to end against a running stack (docker compose up):
HIVEIT_URL=http://localhost:3000 pnpm --filter @hiveit/dashboard test:e2e
```

A dashboard dev server on :3001 needs the API to allow its origin:
set `HIVEIT_CORS_ORIGINS=http://localhost:3001` on the API and
`NEXT_PUBLIC_HIVEIT_API_BASE=http://localhost:3000` for the dashboard.

Releasing: tag `vX.Y.Z` on `main` to publish the image; add a changeset (`pnpm changeset`)
with any SDK change and merge the "version packages" pull request to publish to npm. The
docs site's "Releasing" page (`apps/docs/src/content/docs/project/releasing.mdx`) has the
details. Every push to `main` releases, so the path from a branch to `main` has its own
checklist: [CONTRIBUTING.md](CONTRIBUTING.md).

Stack: pnpm workspaces + Turborepo, TypeScript 7 (native), Fastify 5, Zod 4, Postgres 18,
ClickHouse 26.8, Next.js 16 + React 19 + Tailwind 4 for the dashboard, Vitest 5, Playwright,
Biome, tsdown for the publishable SDK packages. Conventions, layering and the roadmap are in
[AGENTS.md](AGENTS.md).
