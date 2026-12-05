-- BC Geometry Control — initial Neon schema (Step 4A)
-- Idempotent: safe to re-apply via migration runner (skips when version recorded).

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  project_name TEXT NOT NULL,
  package_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS projects_identity_lower
  ON projects (lower(trim(project_name)), lower(trim(package_name)));

CREATE TABLE IF NOT EXISTS workspace_pointer (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  active_project_id TEXT REFERENCES projects (id) ON DELETE SET NULL,
  active_project_name TEXT NOT NULL DEFAULT '',
  saved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS project_engineering (
  project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL,
  info JSONB NOT NULL DEFAULT '{}'::jsonb,
  horizontal JSONB NOT NULL DEFAULT '[]'::jsonb,
  vertical JSONB NOT NULL DEFAULT '[]'::jsonb,
  show_circles BOOLEAN NOT NULL DEFAULT true,
  span JSONB NOT NULL DEFAULT '{}'::jsonb,
  segment JSONB NOT NULL DEFAULT '{}'::jsonb,
  construction_deflection JSONB NOT NULL DEFAULT '{}'::jsonb,
  control_line JSONB NOT NULL DEFAULT '{}'::jsonb,
  setting_out JSONB NOT NULL DEFAULT '{}'::jsonb,
  applied JSONB
);

CREATE TABLE IF NOT EXISTS project_ui_selection (
  project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  segment_group_index INTEGER NOT NULL DEFAULT 0,
  survey_group_index INTEGER NOT NULL DEFAULT 0,
  form_traveller_group_index INTEGER NOT NULL DEFAULT 0,
  setting_out_group_index INTEGER NOT NULL DEFAULT 0,
  construction_deflection_group_index INTEGER NOT NULL DEFAULT 0,
  control_line_group_index INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS project_legacy_by_name (
  legacy_name TEXT PRIMARY KEY,
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('SUPERVISOR', 'SURVEYOR', 'VIEWER')),
  active BOOLEAN NOT NULL DEFAULT true,
  last_login TIMESTAMPTZ,
  login_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(trim(username)));

CREATE INDEX IF NOT EXISTS users_active_supervisors
  ON users (role, active)
  WHERE role = 'SUPERVISOR' AND active = true;

CREATE TABLE IF NOT EXISTS survey_submissions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  bcm_key TEXT NOT NULL,
  node_id TEXT NOT NULL,
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('active', 'historical', 'cancelled')),
  payload JSONB NOT NULL,
  submitted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS survey_submissions_one_active_per_node
  ON survey_submissions (project_id, bcm_key, node_id)
  WHERE lifecycle = 'active';

CREATE INDEX IF NOT EXISTS survey_submissions_project_bcm
  ON survey_submissions (project_id, bcm_key, node_id, lifecycle);

CREATE TABLE IF NOT EXISTS survey_groups (
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  bcm_key TEXT NOT NULL,
  selected_node_id TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (project_id, bcm_key)
);

CREATE TABLE IF NOT EXISTS survey_nodes (
  project_id TEXT NOT NULL,
  bcm_key TEXT NOT NULL,
  node_id TEXT NOT NULL,
  draft JSONB,
  active_submission_id TEXT REFERENCES survey_submissions (id) ON DELETE SET NULL,
  PRIMARY KEY (project_id, bcm_key, node_id),
  FOREIGN KEY (project_id, bcm_key) REFERENCES survey_groups (project_id, bcm_key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS form_traveller_records (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  package_name TEXT NOT NULL DEFAULT '',
  bcm_key TEXT NOT NULL,
  existing_node_id TEXT NOT NULL DEFAULT '',
  next_node_id TEXT NOT NULL DEFAULT '',
  approved_at TIMESTAMPTZ,
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS form_traveller_records_scope
  ON form_traveller_records (project_id, bcm_key, next_node_id);

CREATE TABLE IF NOT EXISTS form_traveller_nodes (
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  bcm_key TEXT NOT NULL,
  node_id TEXT NOT NULL,
  draft JSONB,
  approved_record_id TEXT REFERENCES form_traveller_records (id) ON DELETE SET NULL,
  PRIMARY KEY (project_id, bcm_key, node_id)
);

CREATE TABLE IF NOT EXISTS casting_approvals (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  package_name TEXT NOT NULL,
  bcm_key TEXT NOT NULL,
  next_node_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('approved', 'cancelled')),
  revision INTEGER NOT NULL CHECK (revision >= 0),
  approved_at TIMESTAMPTZ NOT NULL,
  cancelled_at TIMESTAMPTZ,
  approved_by TEXT NOT NULL DEFAULT '',
  cancelled_by TEXT NOT NULL DEFAULT '',
  cancellation_reason TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE UNIQUE INDEX IF NOT EXISTS casting_approvals_one_approved_per_scope
  ON casting_approvals (project_id, package_name, bcm_key, next_node_id)
  WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS casting_approvals_scope_revision
  ON casting_approvals (project_id, package_name, bcm_key, next_node_id, revision);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects (id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS audit_log_occurred_at ON audit_log (occurred_at DESC);

CREATE INDEX IF NOT EXISTS audit_log_project_id ON audit_log (project_id);