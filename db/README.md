# Neon database (development)

## Prerequisites

- `DATABASE_URL` in `.env.local` must point at the **Neon development branch** only.
- Set `BC_GEOMETRY_NEON_TARGET=development` in `.env.local` before any DDL command.
- Optional: `BC_GEOMETRY_NEON_BLOCKED_HOST_SNIPPETS=prod,production` to hard-block hostnames.

## Commands

| Script | Purpose |
|--------|---------|
| `npm run db:ping` | `SELECT 1` connectivity check |
| `npm run db:backup-json` | Copy `shared-project.json`, `users.json`, `auth-sessions.json` to `data/backups/pre-ddl-*` |
| `npm run db:migrate` | Apply versioned SQL in `db/migrations/` (development guard required) |
| `npm run db:verify-schema` | Assert expected tables and partial unique indexes exist |
| `npm run db:import-json` | Dry-run import (counts + canonical SHA-256); `npm run db:import-json -- --apply` imports into Neon (development) |
| `npm run db:verify-import` | Read-only compare JSON sources to database (counts, users, per-project canonical hashes) |

**Local runtime (Neon):** `BC_GEOMETRY_PERSISTENCE=neon` in `.env.local` + restart dev server. Projects, users, **sessions** (hashed tokens in `auth_sessions`), and login rate limits → Neon. Apply `003_auth_sessions.sql` via `npm run db:migrate` before first login. Legacy `data/auth-sessions.json` is not used in Neon mode (file may still be cleared by `db:cutover-prep`).

| Command | Purpose |
|--------|---------|
| `npm run db:cutover-prep` | Backup JSON, verify/import Neon, clear Neon + JSON sessions |
| `npm run db:verify-import` | JSON vs Neon counts + canonical hashes |
| `npm run db:ping` | Neon connectivity |

**Rollback:** `BC_GEOMETRY_PERSISTENCE=json`, restart — JSON files unchanged; Neon-only edits after cutover are not in those files.

**Vercel:** See [docs/VERCEL.md](../docs/VERCEL.md) for production env vars (`DATABASE_URL`, `BC_GEOMETRY_PERSISTENCE=neon`, `BC_GEOMETRY_SESSION_SECRET`, separate production branch).

**Isolated Neon tests:** `BC_GEOMETRY_TEST_NEON=1 npm test` (disposable ids only).

## Rollback (schema)

1. Stop using Neon repositories (keep `BC_GEOMETRY_PERSISTENCE=json` or default file storage).
2. Restore JSON from `data/backups/pre-ddl-*` or dated archives if files were ever replaced.
3. To drop Neon objects (development only, after explicit approval):

```sql
DROP TABLE IF EXISTS audit_log, casting_approvals, form_traveller_nodes, form_traveller_records,
  survey_nodes, survey_groups, survey_submissions, users, project_legacy_by_name,
  project_ui_selection, project_engineering, workspace_pointer, projects, schema_migrations CASCADE;
```

4. Re-run `npm run db:migrate` when ready to recreate empty schema.

## Migrations

- Files: `db/migrations/NNN_name.sql`
- Applied versions recorded in `schema_migrations`
- Re-running `db:migrate` skips versions already recorded; SQL uses `IF NOT EXISTS` for objects inside each version.