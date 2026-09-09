-- One statement per ClickHouse migration file (ClickHouse rejects multi-statement queries).
--
-- ReplacingMergeTree deduplicates rows that share the full sorting key at merge
-- time; queries read with FINAL so duplicates from SDK retries never surface.
-- The key leads with project_id and day so the insights query prunes granules
-- by tenant and time range; hashed distinct_id keeps a user's events adjacent
-- for the funnel and retention queries that come later.
CREATE TABLE IF NOT EXISTS events (
  project_id UUID,
  event_id UUID,
  event_name LowCardinality(String),
  distinct_id String,
  timestamp DateTime64(3, 'UTC'),
  received_at DateTime64(3, 'UTC'),
  properties String CODEC(ZSTD(3)),
  sdk_name LowCardinality(String),
  sdk_version LowCardinality(String)
)
ENGINE = ReplacingMergeTree
PARTITION BY toYYYYMM(timestamp)
ORDER BY (project_id, toDate(timestamp), event_name, cityHash64(distinct_id), cityHash64(event_id))
