# AGENTS.md

Operating manual for anyone, human or agent, who changes this repository. Read it fully
before editing. It is deliberately opinionated: when in doubt, do the boring thing that
matches what is already here.

## What this is

hiveit is self-hosted product analytics: one Docker container, one line in your backend.
Customers mount a proxy route in their own app (Express, Next.js) so browser events reach
this service without CORS or ad-blocker fights. The service ingests explicit events
(`track("signup", {...})`), stores them in ClickHouse, and answers analytics queries.

Current state: every roadmap step is done: monorepo skeleton, CI gate,
`docker compose up`, ingestion, ClickHouse storage, the three query types (trends, funnels,
retention), the event explorer, saved reports, API-key auth, admin API, ops endpoints, the
`@hiveit/core` SDK, the `@hiveit/express` adapter and their contract tests, identity
(persons, `$identify`/`$create_alias` merging, person-aware `unique_users`), the dashboard,
the `@hiveit/next` and `@hiveit/browser` SDKs, the CI gate (`tooling/gate`) and the
autonomous loop (`apps/agent`) in dry-run mode. See "Roadmap" at the bottom.

## Commands

```sh
pnpm install
cp .env.example .env                     # then set HIVEIT_ADMIN_TOKEN (>= 32 chars)
docker compose up -d --build             # full stack: api :3000, postgres :5433, clickhouse :8123
pnpm smoke                               # end-to-end check against the running stack
pnpm seed:demo                           # a month of realistic demo events and reports in an "Acme Store" project

docker compose up -d postgres clickhouse # databases only, then:
pnpm --filter @hiveit/api dev            # API on the host with live reload (Node type stripping)
pnpm --filter @hiveit/dashboard dev      # dashboard on :3001 (needs HIVEIT_CORS_ORIGINS on the API)

pnpm lint | pnpm typecheck | pnpm gate:migrations | pnpm test | pnpm build | pnpm test:bundle
pnpm check                                               # all of the above, in order
pnpm gate:blast-radius --base origin/main --branch $(git branch --show-current)  # size a PR
HIVEIT_AGENT_MODE=local HIVEIT_AGENT_REPO_DIR=$(pwd) \
  node apps/agent/src/cli.ts tick                        # the loop, nothing leaves the machine
HIVEIT_URL=http://localhost:3000 pnpm --filter @hiveit/dashboard test:e2e  # Playwright, real stack
HIVEIT_TEST_POSTGRES_URL=postgres://hiveit:hiveit@localhost:5433/hiveit \
HIVEIT_TEST_CLICKHOUSE_URL=http://hiveit:hiveit@localhost:8123 \
pnpm test:integration                    # real databases; refuses to run without the URLs
pnpm format                              # biome format --write .
```

Targeted:

```sh
pnpm --filter @hiveit/api exec vitest run src/modules/ingest/event-buffer.test.ts
pnpm --filter @hiveit/api exec vitest run -t "rate limits"
```

## Layout

```
apps/api/                 Fastify service; also serves the dashboard's export
  migrations/postgres/    numbered SQL, multi-statement OK, run in a transaction
  migrations/clickhouse/  numbered SQL, ONE statement per file, must be idempotent
  src/
    index.ts              entrypoint: config -> migrations -> app -> listen -> shutdown
    app.ts                buildApp(): plugins, hooks, routes. No business logic.
    composition.ts        production wiring (Postgres + ClickHouse adapters)
    config.ts             Zod-validated env -> structured Config
    errors.ts             AppError hierarchy = the HTTP error contract
    plugins/              auth, error handler, metrics, rate limit, request context
    modules/
      ingest/             POST /e: schema, normalize, EventBuffer
      events/             AnalyticsEvent, EventStore interface, ClickHouse adapter
      query/shared/       what every query type shares: Zod pieces, bucket maths, SQL building
                          blocks (filters, scope, person-resolution join)
      query/insights/     spec (Zod), compile (spec -> SQL), assemble (rows -> series)
      query/funnels/      ordered funnel via windowFunnel; spec, compile, assemble
      query/retention/    cohort grid; spec, compile, assemble
      query/events/       event explorer: recent raw events (cursor) and event names
      reports/            saved reports in Postgres, spec validated per kind on write
      identity/           persons: plan (pure merge rules), model (reference impl), Postgres
                          executor, mirror (Postgres -> ClickHouse mapping), persons route
      projects/           projects + API keys: types, repository, Postgres adapter, service, admin routes
      health/             /health, /ready
    infra/                Postgres pool, ClickHouse client, migration runners
    observability/        pino logger, Prometheus metrics (@prometheus-io/client)
    testing/              in-memory doubles + fixtures (not shipped)
  test/api/               HTTP tests via app.inject() over the in-memory graph
  test/contract/          SDK <-> service contract tests with pinned wire fixtures
  test/integration/       real Postgres + ClickHouse, throwaway database per file
apps/dashboard/           Next.js static export the API container serves from its own origin
  src/app/                one route per page; every page is a client component
  src/api/                typed fetch client + React Query hooks (one hook per endpoint)
  src/auth/               the admin token and the chosen project: validation, masking, localStorage
  src/projects/           ProjectProvider: the project list, the open project, useScope() for hooks
  src/components/charts/  SVG charts; scale.ts and theme.ts hold the pure parts
  src/components/query/   the query builder pieces shared by all three builders
  src/components/ui/      primitives (Card, Button, Segmented, ...) and Dropdown (Select, Combobox, Popover)
  src/components/shell/   the rail + sidebar shell, project switcher, icons (Reicon, aria-hidden by default)
  src/components/settings/  projects and API keys (admin token only)
  src/app/settings/       the settings space: projects & keys, appearance
  src/lib/                dates, formatting and the wire spec shapes
  e2e/                    Playwright, against a real `docker compose up` stack
apps/agent/               the autonomous loop; a protected path the agent cannot edit
  prompts/                the author and reviewer prompts (protected)
  src/loop.ts             tick(): validate -> worktree -> author+gate -> PR -> review -> outcome
  src/{runner,workspace,gate,pull-requests}.ts   Claude Code, git worktrees, the gate, GitHub
  src/tickets/            Notion and Markdown-file ticket sources
  examples/tickets/       a ticket the local run can pick up; docs/ticket-template.md says why
tooling/gate/             the deterministic CI gate (protected): migration linter, blast radius
  src/migrations/rules.ts what a migration may do; src/blast-radius/policy.ts what a PR may touch
packages/core/            @hiveit/core: zero-dependency client (batcher, transport, identity)
packages/express/         @hiveit/express: req.hiveit middleware + browser proxy route
packages/browser/         @hiveit/browser: page context, pageviews, autocapture, storage
  test/                   runs the built <script> bundle in a bare global scope
packages/next/            @hiveit/next: App Router route, client provider, server client
scripts/smoke.mjs         compose smoke test (also runs in CI)
scripts/seed-demo.mjs     deterministic demo data: 30 days of visits, signups, purchases, identities, saved reports
tooling/tsconfig/         shared tsconfig bases (node.json for apps, library.json for packages)
```

Data flow, ingestion: SDK -> `POST /e` (write key) -> Zod -> `normalizeIncomingEvent` ->
`EventBuffer` (in-memory, size/interval flush, retry with back-off) -> ClickHouse
`events` (ReplacingMergeTree keyed on event id).

Data flow, query (same shape for insights, funnels, retention): `POST /api/v1/query/<type>`
(read key) -> Zod spec -> `resolve*Query` (dates parsed) -> `compile*Query` (pure,
parameterised SQL) -> ClickHouse (`FINAL`) -> `assemble*Result` (pure, dense output).
Anything that counts users joins events to the mirrored `person_distinct_ids` mapping
(`personResolvedSql`) so merged ids count once. A new query type is a new directory with
those four files plus a method on `EventStore`; SQL building blocks go in `query/shared`.

Data flow, identity: `$identify`/`$create_alias` in a batch -> `IdentityService.applyEvents`
(before buffering) -> `planIdentify`/`planAlias` (pure: lookup -> actions) -> executor
(`InMemoryIdentityStore` in tests, `PostgresIdentityRepository` in one per-project-locked
transaction) -> `IdentityMirrorSync` polls Postgres by an `(updated_at, version)` keyset
cursor and copies the mapping into ClickHouse (`ReplacingMergeTree(version)`).

## Conventions that shape everything

- **Layering.** Route handlers validate, call a service or store, and shape the response.
  Rules live in modules (`service.ts`, pure functions). Fastify types never leak below
  `routes.ts`/`plugins/`.
- **Every boundary is validated with Zod**: HTTP bodies and params, environment variables,
  Postgres rows, ClickHouse rows. TypeScript types are not runtime guarantees.
- **Wire format is snake_case; code is camelCase.** Request/response schemas are the public
  contract. Map explicitly at the edge; do not leak internal shapes.
- **Errors are `AppError` subclasses** rendered by `plugins/error-handler.ts` into
  `{ error: { code, message, details? }, request_id }`. 5xx bodies never carry internals.
  Add a new subclass rather than throwing ad hoc objects.
- **Two composition roots**: `src/composition.ts` (real) and `src/testing/in-memory.ts`
  (fakes). A new dependency is added to both. No DI container.
- **Storage stays behind interfaces** (`EventStore`, `ProjectRepository`). SQL lives only in
  adapters and in `query/**/compile.ts` plus `query/shared/sql.ts`. User input never enters
  SQL text: ClickHouse query parameters (`{name:Type}`) and `$n` placeholders only. Every
  compiler has an injection test asserting hostile input never appears in the SQL.
- **Migrations are immutable once applied** (checksums are verified on boot). Fix forward
  with a new file. Expand/contract only: never a change that the previous release cannot
  run against.
- **TypeScript**: strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`,
  `erasableSyntaxOnly` (no enums, no parameter properties, no namespaces). Relative imports
  carry the `.ts` extension. No `any`; `unknown` at boundaries.
- **Biome is the only formatter/linter** (2 spaces, 100 cols, LF). `noFloatingPromises` and
  `noMisusedPromises` are errors. Husky runs `biome check --staged` on commit.
- **Logging**: pino, JSON in production. Never log `Authorization`, API keys, admin tokens or
  raw event payloads. Request logs are debug-level for 2xx/3xx, info for 4xx+.
- **Metrics**: `@prometheus-io/client` (the renamed prom-client), `hiveit_` prefix, exposed on `/metrics`. Route labels use the
  route pattern, never the raw URL.
- **Security defaults**: write keys ingest only, read keys query only, admin token for
  operator endpoints (and, with an `x-hiveit-project` header, for reads of one project:
  `requireProjectRead` in `plugins/auth.ts`; never for `/e`), constant-time token
  comparison, keys stored as SHA-256, per-key rate limits, helmet headers, body limits,
  timestamps clamped, unknown fields rejected.
- **Dependencies**: prefer the platform (Node 24 has fetch, type stripping, test-free
  timers). pnpm enforces a minimum release age; a brand-new version may be rejected.
- **SDK packages** (`packages/*`) ship TypeScript source inside the workspace (`exports`
  points at `src/index.ts`; `publishConfig` swaps in `dist/` for publishing, built by
  tsdown as ESM + CJS with types). `@hiveit/core` has zero runtime dependencies and must
  stay isomorphic (no Node-only APIs). SDKs never throw after construction; every problem
  goes to `onError`. Adapters wrap `HiveitClient`; they do not reimplement queueing, and
  they identify themselves through the `sdk` option rather than forging events.
- **Browser code takes its world as an argument.** `window`, `localStorage` and DOM
  elements arrive as parameters typed structurally, so every piece is testable with plain
  objects and the same module is safe to import during server rendering. Anything read from
  `localStorage` is validated on the way out: it is a shared, cross-version surface.
- **Never capture what a user typed.** Autocapture reads `textContent` and authored
  attributes only, skips sensitive input types outright, and honours
  `data-hiveit-no-capture`. URLs lose their query and hash before becoming a property;
  campaign parameters are added back by name.
- **Migrations are expand-only.** A deploy overlaps the old and new version and a rollback
  runs old code against the new schema, so a migration may only add. Drops, renames, type
  changes, `NOT NULL` without a default, immediately validated constraints, `TRUNCATE`,
  `DELETE`, `UPDATE` are contract steps: `pnpm gate:migrations` refuses them unless the
  file carries `-- hiveit-migration: allow <rule> because <reason>`, and the agent cannot
  ship them at all. A migration already on `main` is never edited or deleted; write the
  next one. ClickHouse files hold exactly one statement in a form safe to run twice.
- **Protected paths.** `tooling/gate/src/blast-radius/policy.ts` lists what a PR from the
  agent may not touch and how big it may be. Changing the list is itself a protected
  change. When you add something the agent must not be able to alter (a secret-handling
  module, a new ratchet), add it there.
- **Wire fixtures** in `apps/api/test/contract/fixtures` are the SDK contract. A change
  there is a contract change and needs its own ticket; never "fix" a fixture to make a
  test pass.
- **The dashboard is a static export, never a Node server.** It has no secrets of its own
  and no server-side data access: the operator signs in with the admin token, which is kept
  in localStorage and sent as a bearer token; the first run creates the first project, and
  the open project (sidebar switcher, remembered in localStorage) travels as the
  `x-hiveit-project` header on every query. The API container serves the export from the
  same origin, so there is no CORS in the default deployment. Anything that needs a server
  belongs in the API.
- **Charts follow the data-viz rules** kept in the `dataviz` skill: categorical hues are
  assigned by fixed slot and never cycled, sequential data uses one hue, a legend is present
  for two or more series and absent for one, text never wears a series color, and every
  chart ships a table view holding the same numbers. Colors are CSS custom properties in
  `globals.css` so light and dark swap in one place; anything painted on the theme-invariant
  ramp needs theme-invariant ink too.
- **Identity rules live in `modules/identity/plan.ts` and nowhere else.** Executors apply
  actions verbatim. The one rule that must survive every change: two identified persons
  are never merged. Every identity command is idempotent. Person mapping timestamps are
  millisecond precision on purpose (the mirror cursor round-trips through JavaScript dates).

## Testing rules

- Tests are part of the change, not a follow-up. Write or update them first.
- **Unit tests** sit next to the code (`*.test.ts`) and cover pure logic: buffer, compiler,
  bucketing, assembly, config, key codec, auth cache.
- **Property-based tests** (fast-check) drive the identity planner through the in-memory
  model with random command sequences (`plan.test.ts`), and the integration suite runs the
  same sequences against Postgres and requires identical states (`identity.test.ts`). New
  identity behaviour needs a property, not just an example.
- **API tests** (`test/api`) drive the real Fastify app with `app.inject()` over the
  in-memory graph. Cover: happy path, invalid input, missing/wrong key, not found, limits.
- **Integration tests** (`test/integration`) hit real Postgres and ClickHouse and are the
  only place adapters and SQL are trusted. They create and drop a database per file.
- **Contract tests** (`test/contract`) run each SDK against the real HTTP service (in
  process, in-memory stores) with a deterministic clock and id generator: the SDK's output
  must equal the pinned fixture, and the stored events must match what it describes.
- **Smoke** (`scripts/smoke.mjs`) proves the compose stack end to end, including dedup.
- **End-to-end** (`apps/dashboard/e2e`) drives a browser against a real `docker compose up`
  stack: it seeds events through the Express SDK's proxy route and reads them back as a
  trend, a funnel and a retention grid. Nothing is mocked, and it is not part of `pnpm test`.
- Coverage thresholds in `apps/api/vitest.config.ts` are a ratchet: raise them when
  coverage rises, never lower them.
- Tests assert behaviour and contracts, not implementation details. A test that cannot fail
  is not a test.

## Do not touch without a dedicated ticket

- Applied migration files, the ClickHouse `events` sort key or engine.
- Public wire contracts: `POST /e` body, the error envelope, the insights response, key
  prefixes (`hvw_`, `hvr_`), the contract fixtures, and the public API of `@hiveit/core`.
- `.github/workflows/ci.yml`, `biome.json`, `tooling/tsconfig/*`, this file.
- Coverage thresholds (downward).
- Anything under `docker-compose.yml`/`Dockerfile` that changes ports or credentials.

## Out of scope for v1 (do not drift into these)

Cohorts, feature flags, session replay, alerts, auto-capture of every HTTP request
(opt-in, later), per-project timezones (everything is UTC), self-service signup, a
multi-node ClickHouse topology.

## Roadmap

1. Monorepo skeleton, CI gate, docker compose that boots. **Done.**
2. Ingest + ClickHouse storage + a curl-able insights query. **Done.**
3. `@hiveit/core` SDK + `@hiveit/express` adapter + contract test against a real service.
   **Done.**
4. Identity: `distinct_id`, `anonymous_id`, `identify()` merges, `alias()`; persons in
   Postgres; property-based tests for the merge logic before any UI. **Done.**
5. Query API: funnels (ordered, conversion window) and retention (cohort grid), each a pure
   `QuerySpec -> SQL` function like insights. Then the dashboard (Next.js, served from this
   container), one chart type at a time. **Done.**
6. `@hiveit/next` and `@hiveit/browser`. **Done.**
7. Autonomous agent loop in dry-run mode; migration linter; blast-radius limits in CI.
   **Done.** The loop opens PRs and never merges. The staged rollout from here is a
   decision a person makes after reading its PRs for a while: auto-merge for low-priority
   tickets first, then everything, with staging deploys, smoke tests and automatic rollback
   built before the second step.
