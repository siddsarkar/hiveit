-- Saved reports: a named query spec the dashboard can reopen. The spec is
-- validated against the query schema of its kind when written; it is stored
-- as the normalised (defaults applied) form.

CREATE TABLE reports (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('insights', 'funnel', 'retention')),
  spec jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX reports_project_id_updated_at_idx ON reports (project_id, updated_at DESC);
