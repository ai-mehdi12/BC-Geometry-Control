import { parseUserRole } from "../auth/roles"
import type { UserRecord } from "../auth/types"
import type { ProjectMetadata } from "../storage/shared-file"
import type { LoadedImportBundle } from "./json-import-load"
import { rebuildProjectRecordFromDb } from "./json-import-rebuild"
import { createNeonSql } from "./neon-sql"
import { isoTimestampString } from "./timestamps"

function readUserRow(row: Record<string, unknown>): UserRecord | null {
  const role = parseUserRole(row.role)
  if (!role) return null
  return {
    id: String(row.id),
    username: String(row.username),
    fullName: String(row.full_name),
    email: String(row.email ?? ""),
    role,
    active: Boolean(row.active),
    lastLogin: row.last_login ? isoTimestampString(row.last_login) : null,
    loginCount: Number(row.login_count) || 0,
    createdAt: isoTimestampString(row.created_at),
    passwordSalt: String(row.password_salt),
    passwordHash: String(row.password_hash),
  }
}

/** Read-only export of application data from Neon (no sessions or rate limits). */
export async function loadImportBundleFromNeon(databaseUrl: string): Promise<
  | { ok: true; bundle: LoadedImportBundle }
  | { ok: false; message: string }
> {
  const sql = createNeonSql(databaseUrl)
  if (!sql) return { ok: false, message: "DATABASE_URL is not configured." }

  const projectRows = await sql`
    SELECT id, project_name, package_name, created_at, updated_at
    FROM projects
    ORDER BY updated_at DESC
  `
  const registry: ProjectMetadata[] = projectRows.map((row) => ({
    id: String(row.id),
    name: String(row.project_name),
    packageName: String(row.package_name),
    createdAt: isoTimestampString(row.created_at),
    updatedAt: isoTimestampString(row.updated_at),
  }))

  const projects: LoadedImportBundle["store"]["projects"] = {}
  for (const meta of registry) {
    const record = await rebuildProjectRecordFromDb(meta.id, databaseUrl)
    if (!record) return { ok: false, message: `Project ${meta.id} is missing engineering rows in Neon.` }
    projects[meta.id] = record
  }

  const pointerRows = await sql`SELECT active_project_id, active_project_name, saved_at FROM workspace_pointer WHERE id = 1`
  const pointer = pointerRows[0]

  const legacyRows = await sql`SELECT legacy_name, payload FROM project_legacy_by_name`
  const legacyByName: Record<string, unknown> = {}
  for (const row of legacyRows) {
    legacyByName[String(row.legacy_name)] = row.payload
  }

  const userRows = await sql`SELECT * FROM users ORDER BY username`
  const users: UserRecord[] = []
  for (const row of userRows) {
    const parsed = readUserRow(row as Record<string, unknown>)
    if (!parsed) return { ok: false, message: `Invalid user row in Neon: ${String((row as { id?: string }).id || "")}` }
    users.push(parsed)
  }

  return {
    ok: true,
    bundle: {
      store: {
        active: String(pointer?.active_project_name || ""),
        activeId: String(pointer?.active_project_id || ""),
        savedAt: pointer?.saved_at ? isoTimestampString(pointer.saved_at) : "",
        registry,
        projects,
        legacyByName,
      },
      users,
    },
  }
}