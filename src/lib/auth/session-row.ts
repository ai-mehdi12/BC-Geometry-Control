import { parseUserRole } from "./roles"
import type { SessionUser } from "./types"
import { isoTimestampString } from "../db/timestamps"

export type JoinedSessionRow = {
  id?: unknown
  username?: unknown
  full_name?: unknown
  email?: unknown
  role?: unknown
  active?: unknown
  expires_at?: unknown
  revoked_at?: unknown
}

/** Same accept/reject rules as a session lookup followed by a user lookup. */
export function sessionUserFromJoinedRow(row: JoinedSessionRow | undefined, now = Date.now()): { user: SessionUser | null; dropSession: boolean } {
  if (!row?.id) return { user: null, dropSession: false }
  if (row.revoked_at) return { user: null, dropSession: false }
  const expiresAt = isoTimestampString(row.expires_at)
  if (new Date(expiresAt).getTime() <= now) return { user: null, dropSession: true }
  if (!row.active) return { user: null, dropSession: false }
  const role = parseUserRole(row.role)
  if (!role) return { user: null, dropSession: false }
  return {
    user: {
      id: String(row.id),
      username: String(row.username ?? ""),
      fullName: String(row.full_name ?? ""),
      email: String(row.email ?? ""),
      role,
    },
    dropSession: false,
  }
}
