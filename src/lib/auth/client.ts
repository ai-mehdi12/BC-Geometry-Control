import type { ExportKind } from "./permissions"
import type { UserRole } from "./roles"
import type { SessionUser } from "./types"

export type { SessionUser }

async function readJson(response: Response) {
  return response.json().catch(() => ({}))
}

export async function fetchSession(): Promise<SessionUser | null> {
  const response = await fetch("/api/auth/session", { cache: "no-store", credentials: "include" })
  if (response.status === 401) return null
  const body = await readJson(response)
  return response.ok && body.user ? (body.user as SessionUser) : null
}

export async function loginRequest(username: string, password: string) {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  })
  const body = await readJson(response)
  if (!response.ok || !body.user) return { ok: false as const, message: String(body.message || "Sign in failed.") }
  return { ok: true as const, user: body.user as SessionUser }
}

export async function logoutRequest() {
  await fetch("/api/auth/logout", { method: "POST", credentials: "include" })
}

export type PublicUserRow = {
  id: string
  username: string
  fullName: string
  email: string
  role: UserRole
  active: boolean
  lastLogin: string | null
  loginCount: number
  createdAt: string
}

export async function listUsersRequest() {
  const response = await fetch("/api/users", { cache: "no-store", credentials: "include" })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "Users could not be loaded.") }
  return { ok: true as const, users: (body.users || []) as PublicUserRow[] }
}

export async function createUserRequest(payload: Record<string, unknown>) {
  const response = await fetch("/api/users", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "The user was not created.") }
  return { ok: true as const, user: body.user as PublicUserRow }
}

export async function updateUserRequest(userId: string, payload: Record<string, unknown>) {
  const response = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "The user was not updated.") }
  return { ok: true as const, user: body.user as PublicUserRow }
}

export async function resetPasswordRequest(userId: string, password: string) {
  const response = await fetch(`/api/users/${encodeURIComponent(userId)}/reset-password`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "The password was not reset.") }
  return { ok: true as const }
}

export async function deactivateUserRequest(userId: string) {
  const response = await fetch(`/api/users/${encodeURIComponent(userId)}?mode=deactivate`, {
    method: "DELETE",
    credentials: "include",
  })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "The user was not deactivated.") }
  return { ok: true as const }
}

export async function deleteUserRequest(userId: string) {
  const response = await fetch(`/api/users/${encodeURIComponent(userId)}`, { method: "DELETE", credentials: "include" })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "The user was not deleted.") }
  return { ok: true as const }
}

export async function authorizeExport(kind: ExportKind) {
  const response = await fetch("/api/exports/authorize", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind }),
  })
  const body = await readJson(response)
  if (!response.ok) return { ok: false as const, message: String(body.message || "Export is not permitted for your role.") }
  return { ok: true as const }
}