-- Persons are the identity model: one person may own many distinct ids
-- (anonymous ids merged in by $identify, extra ids added by $create_alias).
-- Postgres is the source of truth; person_distinct_ids is mirrored into
-- ClickHouse (by updated_at/version cursor) so queries can count persons.

CREATE TABLE persons (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  is_identified boolean NOT NULL DEFAULT false,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX persons_project_id_idx ON persons (project_id);

CREATE SEQUENCE person_distinct_ids_version_seq;

CREATE TABLE person_distinct_ids (
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  distinct_id text NOT NULL CHECK (char_length(distinct_id) BETWEEN 1 AND 200),
  person_id uuid NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  -- Monotonic per change; ClickHouse keeps the row with the highest version.
  version bigint NOT NULL DEFAULT nextval('person_distinct_ids_version_seq'),
  -- Millisecond precision: JavaScript dates round-trip exactly, so a keyset cursor never re-reads.
  updated_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds', now()),
  PRIMARY KEY (project_id, distinct_id)
);

CREATE INDEX person_distinct_ids_person_id_idx ON person_distinct_ids (person_id);
CREATE INDEX person_distinct_ids_updated_at_version_idx ON person_distinct_ids (updated_at, version);
