-- Display flag for Casting Control and Cast & Survey.
-- Hiding a BCM does not delete or rewrite geometry, casting, survey, or F/T rows.

CREATE TABLE IF NOT EXISTS bcm_downstream_visibility (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  package_name TEXT NOT NULL,
  bcm_key TEXT NOT NULL,
  bcm_label TEXT NOT NULL DEFAULT '',
  hidden BOOLEAN NOT NULL,
  hidden_by TEXT NOT NULL DEFAULT '',
  hidden_by_name TEXT NOT NULL DEFAULT '',
  hidden_at TIMESTAMPTZ,
  restored_by TEXT NOT NULL DEFAULT '',
  restored_by_name TEXT NOT NULL DEFAULT '',
  restored_at TIMESTAMPTZ,
  CONSTRAINT bcm_downstream_visibility_scope UNIQUE (project_id, package_name, bcm_key)
);
