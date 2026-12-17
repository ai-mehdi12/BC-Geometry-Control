import { generateSessionToken, hashSessionToken, readSessionTtlHours } from "../auth/session-token"
import type { CreatedSession, SessionStore } from "../auth/session-store"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import { isoTimestampString } from "./timestamps"

export function createNeonSessionStore(databaseUrl = readDatabaseUrl()): SessionStore {
  const url = databaseUrl

  function getSql() {
    const client = createNeonSql(url)
    if (!client) throw new Error("DATABASE_URL is not configured.")
    return client
  }

  return {
    backend: "neon",

    async createSession(userId, ttlHours = readSessionTtlHours()) {
      const token = generateSessionToken()
      const tokenHash = hashSessionToken(token)
      const createdAt = new Date()
      const expiresAt = new Date(createdAt.getTime() + ttlHours * 60 * 60 * 1000)
      const sql = getSql()
      await Promise.all([
        sql`
          INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, revoked_at)
          VALUES (
            ${tokenHash},
            ${userId},
            ${createdAt.toISOString()},
            ${expiresAt.toISOString()},
            NULL
          )
        `,
        sql`DELETE FROM auth_sessions WHERE expires_at <= NOW() OR revoked_at IS NOT NULL`,
      ])
      return { token, expiresAt: expiresAt.toISOString() } satisfies CreatedSession
    },

    async resolveUserId(token) {
      const text = String(token || "").trim()
      if (!text) return null
      const tokenHash = hashSessionToken(text)
      const sql = getSql()
      const rows = await sql`
        SELECT user_id, expires_at, revoked_at
        FROM auth_sessions
        WHERE token_hash = ${tokenHash}
        LIMIT 1
      `
      const row = rows[0] as { user_id?: string; expires_at?: string; revoked_at?: string | null } | undefined
      if (!row?.user_id || row.revoked_at) return null
      const expiresAt = isoTimestampString(row.expires_at)
      if (new Date(expiresAt).getTime() <= Date.now()) {
        await sql`DELETE FROM auth_sessions WHERE token_hash = ${tokenHash}`
        return null
      }
      return String(row.user_id)
    },

    async revokeSession(token) {
      const text = String(token || "").trim()
      if (!text) return
      const tokenHash = hashSessionToken(text)
      const sql = getSql()
      await sql`
        UPDATE auth_sessions
        SET revoked_at = COALESCE(revoked_at, NOW())
        WHERE token_hash = ${tokenHash}
      `
      await sql`DELETE FROM auth_sessions WHERE token_hash = ${tokenHash}`
    },

    async clearAllSessions() {
      const sql = getSql()
      await sql`DELETE FROM auth_sessions`
    },
  }
}

export const neonSessionStore = createNeonSessionStore()