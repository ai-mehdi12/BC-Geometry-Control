/** Tables created by db/migrations/001_initial_schema.sql (excluding schema_migrations). */
export const EXPECTED_SCHEMA_TABLES = [
  "projects",
  "workspace_pointer",
  "project_engineering",
  "project_ui_selection",
  "project_legacy_by_name",
  "users",
  "auth_sessions",
  "login_rate_limits",
  "survey_submissions",
  "survey_groups",
  "survey_nodes",
  "form_traveller_records",
  "form_traveller_nodes",
  "casting_approvals",
  "bc_bridge_approvals",
  "bcm_downstream_visibility",
  "audit_log",
] as const

export const EXPECTED_PARTIAL_UNIQUE_INDEXES = [
  "survey_submissions_one_active_per_node",
  "casting_approvals_one_approved_per_scope",
  "bc_bridge_approvals_scope",
  "bcm_downstream_visibility_scope",
] as const

export type ExpectedSchemaTable = (typeof EXPECTED_SCHEMA_TABLES)[number]