-- BCM-level BC Bridge approval. Does not alter engineering, survey, or casting rows.
-- Existing casting approvals and survey submissions stay in place.
-- The application keeps those BCM pairs visible downstream until a Supervisor
-- records an explicit BC Bridge approval. This migration does not backfill one.

CREATE TABLE IF NOT EXISTS bc_bridge_approvals (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  package_name TEXT NOT NULL,
  bcm_key TEXT NOT NULL,
  bcm_label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('approved', 'revoked')),
  approved_by TEXT NOT NULL DEFAULT '',
  approved_by_name TEXT NOT NULL DEFAULT '',
  approved_at TIMESTAMPTZ NOT NULL,
  revoked_by TEXT NOT NULL DEFAULT '',
  revoked_by_name TEXT NOT NULL DEFAULT '',
  revoked_at TIMESTAMPTZ,
  CONSTRAINT bc_bridge_approvals_scope UNIQUE (project_id, package_name, bcm_key)
);
