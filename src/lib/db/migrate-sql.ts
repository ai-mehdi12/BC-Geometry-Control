import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"

export const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db", "migrations")

export type MigrationFile = { version: string; filePath: string; sql: string }

/** Split a SQL file into executable statements (simple parser; no dollar-quoted bodies). */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = []
  let buffer = ""
  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith("--")) continue
    buffer += `${line}\n`
    if (trimmed.endsWith(";")) {
      const statement = buffer.trim()
      if (statement) statements.push(statement.replace(/;\s*$/, ""))
      buffer = ""
    }
  }
  const tail = buffer.trim()
  if (tail) statements.push(tail.replace(/;\s*$/, ""))
  return statements.filter((statement) => statement.length > 0)
}

export function listMigrationFiles(dir = MIGRATIONS_DIR): MigrationFile[] {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((name) => /^\d+_.*\.sql$/i.test(name))
    .sort()
    .map((name) => {
      const filePath = path.join(dir, name)
      const sql = fs.readFileSync(filePath, "utf8")
      const version = name.replace(/\.sql$/i, "")
      return { version, filePath, sql }
    })
}

export async function appliedMigrationVersions(databaseUrl = readDatabaseUrl()): Promise<Set<string>> {
  const sql = createNeonSql(databaseUrl)
  if (!sql) return new Set()
  try {
    const rows = await sql`SELECT version FROM schema_migrations`
    return new Set(rows.map((row) => String((row as { version: string }).version)))
  } catch {
    return new Set()
  }
}

export type RunMigrationResult =
  | { ok: true; applied: string[]; skipped: string[] }
  | { ok: false; message: string; failedVersion?: string }

export async function runPendingMigrations(databaseUrl = readDatabaseUrl()): Promise<RunMigrationResult> {
  const sql = createNeonSql(databaseUrl)
  if (!sql) return { ok: false, message: "DATABASE_URL is not configured." }

  const files = listMigrationFiles()
  if (!files.length) return { ok: false, message: "No migration files found in db/migrations." }

  const applied = await appliedMigrationVersions(databaseUrl)
  const newlyApplied: string[] = []
  const skipped: string[] = []

  for (const migration of files) {
    if (applied.has(migration.version)) {
      skipped.push(migration.version)
      continue
    }
    const statements = splitSqlStatements(migration.sql)
    for (const statement of statements) {
      try {
        await sql.query(statement)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { ok: false, message, failedVersion: migration.version }
      }
    }
    try {
      await sql`INSERT INTO schema_migrations (version) VALUES (${migration.version})`
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ok: false, message: `Recorded migration ${migration.version} failed: ${message}`, failedVersion: migration.version }
    }
    newlyApplied.push(migration.version)
    applied.add(migration.version)
  }

  return { ok: true, applied: newlyApplied, skipped }
}

export async function verifySchemaObjects(databaseUrl = readDatabaseUrl()) {
  const sql = createNeonSql(databaseUrl)
  if (!sql) return { ok: false as const, message: "DATABASE_URL is not configured." }

  const tableRows = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `
  const indexRows = await sql`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
  `

  const tables = new Set(tableRows.map((row) => String((row as { table_name: string }).table_name)))
  const indexes = new Set(indexRows.map((row) => String((row as { indexname: string }).indexname)))

  return { ok: true as const, tables, indexes }
}