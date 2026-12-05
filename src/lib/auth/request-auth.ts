import { getSessionStore, getUserStore } from "@/lib/storage/get-stores"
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

export async function sessionUserFromRequest(request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request)
  const text = String(token || "").trim()
  if (!text) return null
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