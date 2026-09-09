# hiveit

Self-hosted product analytics. One Docker container, one line in your backend.

Explicit events (`track("signup", {...})`) flow through a route you mount in your own app,
land in ClickHouse, and come back as insights. No third-party services, no data leaving
your infrastructure.

**Status:** early. The service (ingestion, storage, insights query, auth, admin API,
operations endpoints) and the first SDKs (`@hiveit/core`, `@hiveit/express`) are in place.
Identity merging, funnels/retention, the dashboard and the Next.js/browser SDKs are next;
see the roadmap in [AGENTS.md](AGENTS.md).

## Quick start

Requirements: Docker with Compose v2.

```sh
cp .env.example .env
# set HIVEIT_ADMIN_TOKEN in .env (at least 32 characters): openssl rand -hex 32
docker compose up -d --build
```

The API listens on `http://localhost:3000`. Migrations run automatically on boot.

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

## SDKs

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

Browsers send events to `/api/hiveit/e` on your own domain (no CORS, no ad-blocked
third-party host) and the proxy attaches the write key. `@hiveit/core` is the
zero-dependency client underneath: batching, retries with back-off, a bounded offline queue,
and `identify`/`alias`/`reset` semantics. See `packages/core` and `packages/express`.

Every SDK is held to the service by contract tests (`apps/api/test/contract`): a scripted
scenario must produce the pinned wire payload, and the real HTTP service must store exactly
what that payload describes.

## HTTP API

All bodies are JSON. Errors share one shape:

```json
{ "error": { "code": "validation_error", "message": "...", "details": [...] }, "request_id": "..." }
```

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/e` | write key | Ingest a batch (1..500 events by default). Returns `202 { accepted }`. |
| POST | `/api/v1/query/insights` | read key | Event counts or unique users over time, with breakdown and filters. |
| POST | `/api/v1/admin/projects` | admin token | Create a project with one write and one read key. |
| GET | `/api/v1/admin/projects` | admin token | List projects. |
| GET | `/api/v1/admin/projects/:project_id/keys` | admin token | List keys (no secrets). |
| POST | `/api/v1/admin/projects/:project_id/keys` | admin token | Issue a key (`{ kind, name }`). |
| DELETE | `/api/v1/admin/keys/:key_id` | admin token | Revoke a key. Takes effect immediately. |
| GET | `/health` | none | Liveness. |
| GET | `/ready` | none | Readiness: Postgres and ClickHouse reachable. |
| GET | `/metrics` | none | Prometheus metrics (`hiveit_*`). Expose only on a private network. |

Keys go in `Authorization: Bearer <key>`. Write keys are public (they may ship in a
browser bundle); read keys and the admin token are secrets.

Ingestion semantics: events are deduplicated by `event_id` (client-generated UUID), so
retries are safe. `timestamp` defaults to server receive time; timestamps more than five
minutes in the future are replaced by it. Requests are rate limited per key
(600/minute by default) and answered with `503` + `Retry-After` when the write buffer is
full. Both are meant to be retried.

Insights semantics: `date_range.to` is exclusive, buckets are UTC (weeks start on Monday),
every bucket in the range is returned (zero-filled). Breakdowns return the most frequent
values (default 25, max 100); property values that are not strings are rendered as their
JSON text, missing ones as `""`.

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
| `HIVEIT_RATE_LIMIT_MAX` / `_WINDOW_MS` | `600` / `60000` | Per key (or IP without a key). |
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
- **Single instance**: ClickHouse migrations assume one migrating process at a time.

## Development

Requirements: Node >= 24, pnpm 11 (`corepack enable`), Docker.

```sh
pnpm install
docker compose up -d postgres clickhouse
cp .env.example .env            # localhost URLs are already in there
pnpm --filter @hiveit/api dev   # http://localhost:3000, restarts on change

pnpm check                      # lint + typecheck + unit/API tests + build
HIVEIT_TEST_POSTGRES_URL=postgres://hiveit:hiveit@localhost:5433/hiveit \
HIVEIT_TEST_CLICKHOUSE_URL=http://hiveit:hiveit@localhost:8123 \
pnpm test:integration           # adapters against the real databases
```

Stack: pnpm workspaces + Turborepo, TypeScript 7 (native), Fastify 5, Zod 4, Postgres 18,
ClickHouse 26.8, Vitest 5, Biome, tsdown for the publishable SDK packages. Conventions,
layering and the roadmap are in [AGENTS.md](AGENTS.md).
