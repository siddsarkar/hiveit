# Load testing

k6 scenarios against a running hiveit stack, plus the small Node scripts around them:
project setup, a bulk seeder, a `/metrics` poller and the correctness check. Nothing here
is part of `pnpm test`; every run is a deliberate `node scripts/load/run.mjs <scenario>`.

What is being measured, and why each scenario exists, is in the plan at the bottom.

## Prerequisites

- Docker (the k6 image is built locally from `grafana/k6`, so no k6 install) and Node 24+.
- A running stack. Production mode, the way customers run it:

  ```sh
  # scenario 1 wants the shipped rate limit (3000 requests / 60 s per key):
  docker compose up -d --build

  # everything else wants the load overlay (raised limit, quieter logs, buffer knobs):
  docker compose -f docker-compose.yml -f docker-compose.load.yml up -d --build
  ```

  The overlay reads `HIVEIT_LOAD_RATE_LIMIT_MAX`, `HIVEIT_LOAD_LOG_LEVEL`,
  `HIVEIT_LOAD_FLUSH_INTERVAL_MS`, `HIVEIT_LOAD_FLUSH_BATCH_SIZE` and
  `HIVEIT_LOAD_MAX_BUFFERED_EVENTS` from the environment or `.env`, so a buffer experiment
  is one variable and a `docker compose up -d api`, no rebuild.
- `HIVEIT_ADMIN_TOKEN` in the environment or in `.env` (the scripts read `.env` themselves).

## Setup

```sh
node scripts/load/setup.mjs --projects 20
```

Creates 20 projects (`load-00-…`, `load-01-…`) with a write key and a read key each and
writes them to `scripts/load/out/keys.json`. The whole `out/` directory is gitignored:
it holds secrets and results. The limiter is per key, so capacity scenarios spread their
requests over all 20 keys; scenario 1 uses only the first.

## Running a scenario

```sh
node scripts/load/run.mjs <scenario> [KEY=VALUE ...] [--no-verify] [--no-poll]
```

| Scenario        | Script              | Default shape                                                                 |
| --------------- | ------------------- | ----------------------------------------------------------------------------- |
| `rate-limit`    | `k6/rate-limit.js`  | 1 key, 100 rps, 2 min. Expects 3000 × 202 then 429 with `retry-after` per window |
| `ingest-ramp`   | `k6/ingest-ramp.js` | 20 keys, 50 events/request, 100 → 2000 rps in 6 steps of 60 s. Aborts a step once its p99 > 500 ms or errors > 1 % |
| `identity-ramp` | same, `IDENTIFY_RATE=0.05` | as above with 5 % `$identify` events (Postgres, per-project lock) |
| `soak`          | `k6/soak.js`        | 300 rps × 50 events, 2 % identify, 45 min, summary per 5 min window            |
| `query`         | `k6/query.js`       | 5, 10, 20 dashboard users × 2 min against project 0 (seed it first)           |
| `mixed`         | `k6/mixed.js`       | ingest 300 rps + 10 dashboard users, 5 min                                    |
| `backpressure`  | `k6/backpressure.js`| 200 rps × 50 events for 4 min; ClickHouse paused at +60 s, resumed at +150 s; 503s retried with the `@hiveit/core` back-off |

Every knob is an environment variable listed at the top of each script and passed as
`KEY=VALUE`:

```sh
node scripts/load/run.mjs ingest-ramp RATE_START=200 RATE_END=1200 STEPS=6 STAGE=90s
node scripts/load/run.mjs soak RATE=400 DURATION=45m
node scripts/load/run.mjs query VUS=5,10,20 STAGE=2m PROJECT=0
node scripts/load/run.mjs backpressure --pause-at 60 --resume-at 150
```

What `run.mjs` does for one run, in order:

1. Builds `hiveit-load-k6:local` (the official image plus `k6/`), so no directory has to be
   shared with Docker Desktop. Keys travel in a throwaway `--env-file` that is deleted after
   the run. Set `HIVEIT_LOAD_K6_BIN=/path/to/k6` to use a local binary instead.
2. Starts `metrics-poll.mjs`, which samples `/metrics` and `docker stats` every 10 s into
   `out/<scenario>-<run>.metrics.csv`, and prints a one-line heartbeat every 30 s.
3. Runs k6 (its full output is tee'd to `out/<scenario>-<run>.k6.log`), pausing and
   resuming ClickHouse on the timer for `backpressure`.
4. Writes `out/<scenario>-<run>.summary.json`: run id, event name, window, exact accepted
   counts from the 202 responses, response breakdown and k6's own export.
5. Runs `verify.mjs` on that summary (every scenario that ingests).

Exit code: `2` when verify fails, otherwise k6's (`99` = a threshold failed, which for a
ramp is simply the breaking point being found).

### Seeding for the query scenarios

```sh
node scripts/load/seed-volume.mjs --events 10000000 --project 0 --concurrency 8
```

Ten million events over 30 days into project 0, through `POST /e` in batches of 500, so the
stored rows are exactly what production writes: `page_view`, `signup`, `add_to_cart`,
`checkout`, `purchase` with country/device/browser/plan properties, repeat visitors, and
`$identify` for `--identify-share` of the signed-up users (default 0.1: identity serialises
per project at roughly 80–100 commands/s, so identifying every signup makes the seed
identity-bound rather than ingest-bound). Deterministic (`--seed`), safe to interrupt, and it
retries 429/503 like the SDKs do. Queries filter by project first (the sort key leads with
`project_id`), so per-project volume is what drives their latency; `--spread` round-robins
over all projects instead when you want a wide table rather than a deep project.

## The correctness check

`verify.mjs` is the assertion that matters most. Every ingest scenario writes one event name
per run (`load_<run id>`) and counts only what the service acknowledged with 202. After the
run it waits for `hiveit_ingest_buffer_events` to reach zero, then sums the insights total for
that event name (and for `$identify`) over every project and compares:

```
verify: run 20260917t215825 (rate-limit), event load_20260917t215825, 20 project(s)
  named events   accepted        6,000   stored        6,000   OK
  $identify      accepted            0   stored            0   OK
  buffer 0, dropped 0, flush failures 0 (process totals since boot)
verify: PASS
```

Fewer stored than accepted is loss. More is a duplicate that `ReplacingMergeTree` + `FINAL`
failed to collapse. Either is a bug in the buffer, the store or the dedup key, not in the
load test. Dropped events (`hiveit_ingest_events_dropped_total`) fail the check as well.

## Reading the results

- **k6 summary** (`*.k6.log`): per-tag lines are the interesting ones. `ingest-ramp` tags every
  request with its `stage`, so `http_req_duration{stage:3}` is the p99 of the fourth level and
  `http_reqs{stage:3}` its achieved throughput; the first stage marked ✗ is where it broke.
  `query` tags by `type` (insights, funnel, retention, explorer, …) and by `stage` (VU level);
  `soak` tags by 5-minute `window`.
- **`dropped_iterations`** in k6 means the generator could not keep the arrival rate (all VUs
  were waiting on the server). Treat the stage it appears in as beyond the breaking point even
  if latency thresholds still passed.
- **`*.metrics.csv`**: server-side truth, 10 s resolution: API CPU %, RSS and heap, event
  loop lag p99, buffer depth, received/flushed events per second, flush duration, ingest and
  query request rates with average latency and the p99 histogram bucket, 429 and 503 rates,
  and per-container CPU and memory from `docker stats`. Open it in a spreadsheet; the soak
  drift and the backpressure buffer curve are obvious in a chart.

### Pass criteria (starting proposal)

| Check                                        | Target                              |
| -------------------------------------------- | ----------------------------------- |
| Ingest p99 at the chosen operating rate      | < 250 ms                            |
| Error rate, excluding deliberate 429/503     | < 1 %                               |
| Dropped events, any scenario                 | 0                                   |
| verify.mjs                                   | PASS on every ingest run            |
| Each query type, p95, 10 M events, 20 users  | < 2 s                               |
| Soak: RSS and event-loop lag                 | flat after warm-up, no upward slope |

Adjust after the first baseline on real hardware; these are thresholds in the scripts
(`MAX_P99_MS`, `MAX_ERROR_RATE`, `MAX_P95_MS`) so they can be tightened per environment.

## Results: first run on a laptop

2026-09-17, Windows 11 laptop. Docker Desktop VM with 8 vCPUs and 3.9 GB RAM shared by the
API container (production mode, the load overlay), Postgres, ClickHouse and k6 itself. Every
number below is relative to that box; see Caveats.

| # | Scenario | Setting | Result |
| - | -------- | ------- | ------ |
| 1 | `rate-limit` | 1 key, 100 rps, 2 min, shipped limit | 6000 × 202 then 6001 × 429, every 429 with a valid `retry-after`. p99 111 ms (202), 17 ms (429). verify PASS. |
| 2 | `ingest-ramp` | 20 keys, 50 events/req, 100 → 400 rps in 4 steps | 100 rps (5 k events/s) p99 11 ms, 200 rps (10 k/s) p99 23 ms, API CPU 27–34 %. 300 rps (15 k/s): buffer full after ~40 s, 503 rate 1.16 %, aborted. **Breaking point ≈ 13–14 k events/s.** verify PASS (1,750,050). |
| 3 | `identity-ramp` | as 2, plus 5 % `$identify` | 100 rps p99 225 ms, 200 rps p99 479 ms at ~90 % API CPU, 300 rps p99 2.7 s with VUs exhausted. **Breaking point ≈ 200 rps = 500 identifies/s over 20 projects.** verify PASS (1,092,392 + 57,358). |
| 4 | `soak` | 180 rps × 50, 2 % identify, **10 min** (of the planned 45) | 0 failed of 107,989. p99 114 ms → 80 ms across the two 5-min windows, RSS 333–339 MB flat, event-loop lag p99 13–16 ms flat, buffer ≤ 1.2 k. 12 dropped iterations at spikes (max 1.06 s). verify PASS (5,291,133 + 108,317). |
| 5 | `query` | project with 10.8 M events, 5/10/20 users | **Beyond this VM.** p95 12–62 s per type, 40 % of requests failed: ClickHouse `MEMORY_LIMIT_EXCEEDED` at its 2.8 GiB cap and k6 60 s timeouts, ClickHouse at 500–750 % CPU. |
| 5b | `query` | project with 1 M events, 5/10/20 users | 100 % answered 200 (1974 requests, 329 dashboard screens). p95 by type: explorer 3.1 s, event names 3.1 s, funnel 3.8 s, unique-user trend 4.1 s, breakdown trend 5.3 s, retention 5.5 s; medians 0.8–2.8 s. ClickHouse CPU-bound on the VM's 8 vCPUs. **Above the 2 s target on this box, with no errors.** |
| 6 | `mixed` | ingest 130 rps + 10 users, 10.8 M project | **Queries starve ingest on a shared, starved ClickHouse.** Inserts took 0.6–2.6 s, buffer full, 77 % of ingest requests 503 or timed out. Still nothing lost: verify PASS (274,139 + 3,911 exact, 32 failed flushes all retried, 0 dropped). |
| 6b | `mixed` | ingest 130 rps + 10 users, 1 M project | Queries: p95 1.6–5.1 s, 99.8 % answered. Ingest: the buffer never filled (≤ 47 k) yet **51 % of `/e` requests got 500** with `timeout exceeded when trying to connect` from the Postgres pool: ClickHouse at 600–700 % CPU slowed Postgres, batches carrying `$identify` held pool connections behind the per-project lock, and the pool ran dry. p99 12.6 s. verify PASS (792,180 + 5,370 exact, 0 dropped). |
| 7 | `backpressure` | 200 rps × 50, ClickHouse paused +60 s → +150 s, retry every `retry-after` (1 s) | Buffer hit 100 k in ~10 s, then 503 + `retry-after`. 3000 parked VUs retrying every second turned into a ~3000 rps storm of full bodies; the API stopped answering `/metrics` and 13 k requests timed out. Through all of it **verify PASS: 1,101,350 accepted = stored, 0 dropped**, 5 failed flushes retried. |
| 7b | `backpressure` | same, retries with the `@hiveit/core` back-off (500 ms → 30 s, jitter) | Same outage, no storm: zero timeouts (checks 100 %), the API kept answering 503 in 1–2 ms at 200–540 rps and `/metrics` never stalled. Flushing resumed ~20 s after the unpause and the 100 k buffer drained in ~110 s. **verify PASS: 1,158,300 accepted = stored, 0 dropped.** 24,807 dropped iterations are batches never started while VUs sat in back-off, as an SDK queue would. |

Seeding 10 M events (10 % identify share) took 743 s at 13,452 events/s: the same ceiling as
scenario 2. A probe with `--identify-share 0` reached 16.2 k events/s; with `1` it fell to
5.6 k events/s.

### What the numbers say

1. **The ingest ceiling is the serial flush.** One insert of 1000 rows takes ~70 ms on this
   box and the buffer keeps one in flight, so ~13–14 k events/s is where the buffer starts to
   fill regardless of API CPU (30 % at 10 k/s). Levers, cheapest first:
   `HIVEIT_LOAD_FLUSH_BATCH_SIZE` in the overlay (bigger inserts amortise the per-insert
   cost), then concurrent flushes in `EventBuffer`, then ClickHouse async inserts.
2. **Identity is ~10× an event.** 5 % `$identify` halves the sustainable rate and pins the
   API CPU; one project's per-project lock serialises to roughly 80–100 identifies/s, which is
   what bounds a single-tenant seed.
3. **A full buffer is rejected after the body is parsed and validated.** With `retry-after:
   1` and many clients that is a storm the API cannot absorb (scenario 7). The SDK's own
   back-off avoids it from the client side (7b); server-side, a cheap capacity check before
   body parsing and a longer, jittered `retry-after` would close it for other clients.
4. **Queries and ingest share one ClickHouse.** On a starved box the dashboard takes ingest
   down with it (6), and `FINAL` over ~11 M rows exceeds a 2.8 GiB memory cap (5). Real
   hardware moves the line; `max_memory_usage` per query, avoiding `FINAL` on the hot paths
   or pre-aggregating would move it further.
5. **A dry Postgres pool turns into 500s, not 503s.** When identity batches queue behind
   the per-project lock long enough to exhaust the pool (6b), the next `/e` fails with a
   connection timeout rendered as a 500. The SDKs retry 5xx so nothing was lost, but a
   pool-exhausted request should answer 503 with `retry-after` like a full buffer does, and
   the pool size and `connectionTimeoutMillis` deserve to be sized against
   `HIVEIT_INGEST_MAX_EVENTS_PER_REQUEST × concurrent requests`.
6. **Delivery is exact.** Across ~17 M events, a forced outage, a starved store and a dry
   pool, every run stored exactly what it acknowledged and dropped nothing.

Gaps in a `*.metrics.csv` are samples the poller could not take because `/metrics` did not
answer within 5 s: a signal in itself (scenario 7).

## Caveats

- Generator and stack share one Docker Desktop VM here, so the numbers above are relative:
  they show the shape of the breaking point, the correctness of delivery and the absence of
  drift, not what a production host does. Run the same commands against a real deployment
  (`HIVEIT_URL=https://analytics.example.com node scripts/load/run.mjs …`) for absolute figures.
- The rate limiter is a fixed window that starts at a key's first request, so scenario 1
  allows ±3 % on the 202/429 split.
- `verify.mjs` counts `$identify` events in the run's time window; if another writer (the
  seeder) sends identifies at the same time the identify line will disagree while the named
  line still holds.
- `backpressure` pauses the container rather than stopping it, so in-flight inserts hang
  until the ClickHouse client times out before the buffer starts retrying with back-off.
  That is the harsher of the two failure modes and the one a network partition produces.

## Files

```
scripts/load/
  run.mjs            one scenario end to end (poller, k6 in Docker, summary, verify)
  setup.mjs          creates the load projects and keys -> out/keys.json
  seed-volume.mjs    bulk, realistic events through POST /e for the query scenarios
  metrics-poll.mjs   /metrics + docker stats -> CSV every 10 s
  verify.mjs         accepted (202) == stored, buffer drained, nothing dropped
  lib.mjs            shared: args, .env, HTTP, Prometheus parsing
  k6/lib.js          shared k6 pieces: keys, batches, counters, stage tags
  k6/queries.js      the dashboard query mix used by query.js and mixed.js
  k6/<scenario>.js   one file per scenario, knobs documented at the top
  k6/Dockerfile      grafana/k6 + these scripts, built by run.mjs
  out/               keys.json and every run's log, export, summary and CSV (gitignored)
docker-compose.load.yml   overlay: raised rate limit, warn logs, buffer knobs
```
