import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import { canonicalProjectRecordSha256 } from "./json-import-canonical"
import { isoTimestampOrNull } from "./timestamps"
import {
  defaultJsonImportPaths,
  buildImportCountsFromBundle,
  type JsonImportCounts,
} from "./json-import-plan"
import { loadImportBundle, type LoadedImportBundle } from "./json-import-load"
import { rebuildProjectRecordFromDb } from "./json-import-rebuild"
import type { UserRecord } from "../auth/types"

export type ImportVerifyMismatch = {
  kind: "project_hash" | "user" | "count"
  projectId?: string
  userId?: string
  message: string
}

export type ImportVerifyResult =
  | {
      ok: true
      counts: { expected: JsonImportCounts; database: JsonImportCounts }
      projectsVerified: number
      usersVerified: number
    }
  | { ok: false; mismatches: ImportVerifyMismatch[]; counts?: { expected: JsonImportCounts; database: JsonImportCounts } }

export async function verifyImportBundle(
  bundle: LoadedImportBundle,
  databaseUrl = readDatabaseUrl(),
): Promise<ImportVerifyResult> {
  const sql = createNeonSql(databaseUrl)
  if (!sql) {
    return { ok: false, mismatches: [{ kind: "count", message: "DATABASE_URL is not configured." }] }
  }

  const expectedCounts = buildImportCountsFromBundle(bundle)
  const databaseCounts = await readDatabaseCounts(sql)
  const mismatches: ImportVerifyMismatch[] = []

  compareCounts(expectedCounts, databaseCounts, mismatches)

  let projectsVerified = 0
  for (const meta of bundle.store.registry) {
    const source = bundle.store.projects[meta.id]
    if (!source) continue
    const rebuilt = await rebuildProjectRecordFromDb(meta.id, databaseUrl)
    if (!rebuilt) {
      mismatches.push({ kind: "project_hash", projectId: meta.id, message: "Project missing from database." })
      continue
    }
    const left = canonicalProjectRecordSha256(source)
    const right = canonicalProjectRecordSha256(rebuilt)
    if (left !== right) {
      mismatches.push({
        kind: "project_hash",
        projectId: meta.id,
        message: `Canonical SHA-256 mismatch (source ${left.slice(0, 12)}… vs database ${right.slice(0, 12)}…).`,
      })
      continue
    }
    projectsVerified += 1
  }

  let usersVerified = 0
  const dbUsers = await sql`
    SELECT id, username, full_name, email, role, active, last_login, login_count, created_at, password_salt, password_hash
    FROM users
  `
  const dbById = new Map(dbUsers.map((row) => [String(row.id), row]))
  for (const user of bundle.users) {
    const row = dbById.get(user.id)
    if (!row) {
      mismatches.push({ kind: "user", userId: user.id, message: "User missing from database." })
      continue
    }
    if (!usersEquivalent(user, row)) {
      mismatches.push({ kind: "user", userId: user.id, message: "User fields differ from source (password hash compared, not printed)." })
      continue
    }
    usersVerified += 1
  }

  if (mismatches.length) {
    return { ok: false, mismatches, counts: { expected: expectedCounts, database: databaseCounts } }
  }

  return {
    ok: true,
    counts: { expected: expectedCounts, database: databaseCounts },
    projectsVerified,
    usersVerified,
  }
}

export async function verifyJsonImport(paths = defaultJsonImportPaths(), databaseUrl = readDatabaseUrl()): Promise<ImportVerifyResult> {
  const loaded = loadImportBundle(paths)
  if (!loaded.ok) {
    return { ok: false, mismatches: [{ kind: "count", message: loaded.message }] }
  }
  return verifyImportBundle(loaded.bundle, databaseUrl)
}

function usersEquivalent(user: UserRecord, row: Record<string, unknown>) {
  return (
    user.username === row.username &&
    user.fullName === row.full_name &&
    user.email === row.email &&
    user.role === row.role &&
    user.active === row.active &&
    (user.loginCount || 0) === Number(row.login_count) &&
    user.passwordSalt === row.password_salt &&
    user.passwordHash === row.password_hash &&
    isoTimestampOrNull(user.lastLogin) === isoTimestampOrNull(row.last_login) &&
    isoTimestampOrNull(user.createdAt) === isoTimestampOrNull(row.created_at)
  )
}

async function readDatabaseCounts(sql: ReturnType<typeof createNeonSql>) {
  if (!sql) {
    return emptyCounts()
  }
  const count = async (query: string) => {
    const rows = await sql.query(query)
    return Number((rows[0] as { count?: string | number })?.count || 0)
  }
  return {
    projects: await count("SELECT COUNT(*)::int AS count FROM projects"),
    legacyByName: await count("SELECT COUNT(*)::int AS count FROM project_legacy_by_name"),
    users: await count("SELECT COUNT(*)::int AS count FROM users"),
    surveyGroups: await count("SELECT COUNT(*)::int AS count FROM survey_groups"),
    surveyNodes: await count("SELECT COUNT(*)::int AS count FROM survey_nodes"),
    surveyActive: await count("SELECT COUNT(*)::int AS count FROM survey_submissions WHERE lifecycle = 'active'"),
    surveyHistorical: await count("SELECT COUNT(*)::int AS count FROM survey_submissions WHERE lifecycle = 'historical'"),
    castingApprovals: await count("SELECT COUNT(*)::int AS count FROM casting_approvals"),
    castingApproved: await count("SELECT COUNT(*)::int AS count FROM casting_approvals WHERE status = 'approved'"),
    castingCancelled: await count("SELECT COUNT(*)::int AS count FROM casting_approvals WHERE status = 'cancelled'"),
    formTravellerNodes: await count("SELECT COUNT(*)::int AS count FROM form_traveller_nodes"),
    formTravellerApproved: await count("SELECT COUNT(*)::int AS count FROM form_traveller_records"),
  }
}

function emptyCounts(): JsonImportCounts {
  return {
    projects: 0,
    legacyByName: 0,
    users: 0,
    surveyGroups: 0,
    surveyNodes: 0,
    surveyActive: 0,
    surveyHistorical: 0,
    castingApprovals: 0,
    castingApproved: 0,
    castingCancelled: 0,
    formTravellerNodes: 0,
    formTravellerApproved: 0,
  }
}

function compareCounts(expected: JsonImportCounts, database: JsonImportCounts, mismatches: ImportVerifyMismatch[]) {
  const keys = Object.keys(expected) as (keyof JsonImportCounts)[]
  for (const key of keys) {
    if (expected[key] !== database[key]) {
      mismatches.push({
        kind: "count",
        message: `Count mismatch for ${key}: expected ${expected[key]}, database ${database[key]}.`,
      })
    }
  }
}