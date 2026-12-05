import { neon, type NeonQueryFunction } from "@neondatabase/serverless"

/** Read Neon connection string from environment (never log the return value). */
export function readDatabaseUrl() {
  const url = process.env.DATABASE_URL?.trim()
  return url || null
}

/** Low-level SQL executor for server-side code. Caller must not expose this to the client. */
export function createNeonSql(databaseUrl = readDatabaseUrl()): NeonQueryFunction<false, false> | null {
  if (!databaseUrl) return null
  return neon(databaseUrl)
}

export type NeonPingResult = { ok: true; value: number } | { ok: false; message: string }

/** Connectivity check: runs `SELECT 1` without creating schema. */
export async function pingNeonDatabase(databaseUrl = readDatabaseUrl()): Promise<NeonPingResult> {
  if (!databaseUrl) {
    return { ok: false, message: "DATABASE_URL is not configured." }
  }
  try {
    const sql = neon(databaseUrl)
    const rows = await sql`SELECT 1 AS value`
    const value = Number((rows[0] as { value?: number | string } | undefined)?.value)
    if (value !== 1) return { ok: false, message: "Database returned an unexpected result for SELECT 1." }
    return { ok: true, value: 1 }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach the database."
    return { ok: false, message }
  }
}