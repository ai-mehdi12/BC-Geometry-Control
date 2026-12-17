import { hashSessionToken } from "@/lib/auth/session-token"
import { createNeonSql } from "@/lib/db/neon-sql"
import { getSessionStore, getUserStore } from "@/lib/storage/get-stores"
import { readPersistenceBackend } from "@/lib/storage/persistence-mode"
import { sessionUserFromJoinedRow, type JoinedSessionRow } from "./session-row"
import type { SessionUser } from "./types"

export const SESSION_COOKIE = "bc-geometry-session"

export function readSessionToken(request: Request) {
  const header = request.headers.get("cookie") || ""
  const parts = header.split(";").map((part) => part.trim())
  for (const part of parts) {
    if (part.startsWith(`${SESSION_COOKIE}=`)) return decodeURIComponent(part.slice(SESSION_COOKIE.length + 1))
  }
  return ""
}

async function neonSessionUser(token: string): Promise<SessionUser | null> {
  const sql = createNeonSql()
  if (!sql) return null
  const tokenHash = hashSessionToken(token)
  const rows = await sql`
    SELECT u.id, u.username, u.full_name, u.email, u.role, u.active, s.expires_at, s.revoked_at
    FROM auth_sessions s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
    LIMIT 1
  `
  const decision = sessionUserFromJoinedRow(rows[0] as JoinedSessionRow | undefined)
  if (decision.dropSession) await sql`DELETE FROM auth_sessions WHERE token_hash = ${tokenHash}`
  return decision.user
}

export async function sessionUserFromRequest(request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request)
  const text = String(token || "").trim()
  if (!text) return null
  if (readPersistenceBackend() === "neon") return neonSessionUser(text)
  const userId = await getSessionStore().resolveUserId(text)
  if (!userId) return null
  const user = await getUserStore().findUserById(userId)
  if (!user || !user.active) return null
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
  }
}

export function sessionCookieHeader(token: string, expiresAt: string) {
  const expires = new Date(expiresAt).toUTCString()
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : ""
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires}${secure}`
}

export function clearSessionCookieHeader() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : ""
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
}