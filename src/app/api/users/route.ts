import { connection } from "next/server"
import { canManageUsers } from "@/lib/auth/permissions"
import { forbidden, jsonResponse, unauthorized } from "@/lib/auth/http"
import { parseUserRole } from "@/lib/auth/roles"
import { sessionUserFromRequest } from "@/lib/auth/request-auth"
import { getUserStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

export async function GET(request: Request) {
  await connection()
  try {
    const actor = await sessionUserFromRequest(request)
    if (!actor) return unauthorized()
    if (!canManageUsers(actor.role)) return forbidden()
    const users = await getUserStore().listPublicUsers()
    return jsonResponse({ ok: true, users })
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) return jsonResponse({ ok: false, message: error.message }, 503)
    return jsonResponse({ ok: false, message: "Could not list users." }, 503)
  }
}

export async function POST(request: Request) {
  await connection()
  try {
    const actor = await sessionUserFromRequest(request)
    if (!actor) return unauthorized()
    if (!canManageUsers(actor.role)) return forbidden()
    const body = await request.json().catch(() => ({}))
    const role = parseUserRole(body.role)
    if (!role) return jsonResponse({ ok: false, message: "Select Supervisor, Surveyor, or Viewer." }, 400)
    const created = await getUserStore().createUser({
      username: String(body.username || ""),
      fullName: String(body.fullName || ""),
      email: String(body.email || ""),
      role,
      active: body.active !== false,
      password: String(body.password || ""),
    })
    if (!created.ok) return jsonResponse(created, 400)
    return jsonResponse(created)
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) return jsonResponse({ ok: false, message: error.message }, 503)
    return jsonResponse({ ok: false, message: "Could not create user." }, 503)
  }
}