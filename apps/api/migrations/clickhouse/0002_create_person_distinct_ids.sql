-- Mirror of Postgres person_distinct_ids, kept current by the identity mirror
-- poller. ReplacingMergeTree(version) keeps the latest mapping per distinct
-- id; readers use argMax(person_id, version) so no FINAL is needed.
CREATE TABLE IF NOT EXISTS person_distinct_ids (
  project_id UUID,
  distinct_id String,
  person_id UUID,
  version UInt64,
  updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (project_id, distinct_id)
