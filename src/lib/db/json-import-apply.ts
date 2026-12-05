import type { UserRecord } from "../auth/types"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import type { LoadedImportBundle } from "./json-import-load"
import {
  buildProjectQueries,
  parseIsoTimestamp,
  type ProjectPersistCounters,
} from "./neon-project-persist"

export type ImportCounters = ProjectPersistCounters

export type ApplyImportResult =
  | { ok: true; imported: ImportCounters; skipped: ImportCounters; failed: number }
  | { ok: false; message: string; failed: number }

function buildUserQueries(txn: Parameters<typeof buildProjectQueries>[0], users: UserRecord[], counters: ImportCounters) {
  const queries = []
  for (const user of users) {
    const createdAt = parseIsoTimestamp(user.createdAt, `user.${user.id}.createdAt`, true)!
    const lastLogin = parseIsoTimestamp(user.lastLogin, `user.${user.id}.lastLogin`)
    queries.push(
      txn`
        INSERT INTO users (
          id, username, full_name, email, role, active, last_login, login_count, created_at, password_salt, password_hash
        )
        VALUES (
          ${user.id},
          ${user.username},
          ${user.fullName},
          ${user.email},
          ${user.role},
          ${user.active},
          ${lastLogin},
          ${user.loginCount || 0},
          ${createdAt},
          ${user.passwordSalt},
          ${user.passwordHash}
        )
        ON CONFLICT (id) DO UPDATE SET
          username = EXCLUDED.username,
          full_name = EXCLUDED.full_name,
          email = EXCLUDED.email,
          role = EXCLUDED.role,
          active = EXCLUDED.active,
          last_login = EXCLUDED.last_login,
          login_count = EXCLUDED.login_count,
          password_salt = EXCLUDED.password_salt,
          password_hash = EXCLUDED.password_hash
      `,
    )
    counters.users += 1
  }
  return queries
}

export async function applyImportBundle(bundle: LoadedImportBundle, databaseUrl = readDatabaseUrl()): Promise<ApplyImportResult> {
  const sql = createNeonSql(databaseUrl)
  if (!sql) return { ok: false, message: "DATABASE_URL is not configured.", failed: 1 }

  const imported = emptyCounters()
  const skipped = emptyCounters()

  try {
    await sql.transaction((txn) => {
      const queries = []
      queries.push(...buildUserQueries(txn, bundle.users, imported))

      for (const [legacyName, payload] of Object.entries(bundle.store.legacyByName)) {
        queries.push(
          txn`
            INSERT INTO project_legacy_by_name (legacy_name, payload)
            VALUES (${legacyName}, ${JSON.stringify(payload)}::jsonb)
            ON CONFLICT (legacy_name) DO UPDATE SET payload = EXCLUDED.payload
          `,
        )
        imported.legacyByName += 1
      }

      for (const meta of bundle.store.registry) {
        const record = bundle.store.projects[meta.id]
        if (!record) continue
        queries.push(...buildProjectQueries(txn, meta, record, imported))
      }

      const savedAt = parseIsoTimestamp(bundle.store.savedAt, "workspace.savedAt")
      queries.push(
        txn`
          INSERT INTO workspace_pointer (id, active_project_id, active_project_name, saved_at)
          VALUES (1, ${bundle.store.activeId || null}, ${bundle.store.active || ""}, ${savedAt})
          ON CONFLICT (id) DO UPDATE SET
            active_project_id = EXCLUDED.active_project_id,
            active_project_name = EXCLUDED.active_project_name,
            saved_at = EXCLUDED.saved_at
        `,
      )

      const runId = `imp_${Date.now().toString(36)}`
      queries.push(
        txn`
          INSERT INTO audit_log (id, occurred_at, action, details)
          VALUES (
            ${runId},
            ${new Date().toISOString()},
            ${"json_import"},
            ${JSON.stringify({ projects: bundle.store.registry.length, users: bundle.users.length })}::jsonb
          )
          ON CONFLICT (id) DO NOTHING
        `,
      )

      return queries
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, message, failed: 1 }
  }

  return { ok: true, imported, skipped, failed: 0 }
}

function emptyCounters(): ImportCounters {
  return {
    users: 0,
    projects: 0,
    legacyByName: 0,
    surveyGroups: 0,
    surveyNodes: 0,
    surveySubmissions: 0,
    formTravellerRecords: 0,
    formTravellerNodes: 0,
    castingApprovals: 0,
  }
}