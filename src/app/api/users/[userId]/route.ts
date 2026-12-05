import { connection } from "next/server"
import { canManageUsers } from "@/lib/auth/permissions"
import { forbidden, jsonResponse, unauthorized } from "@/lib/auth/http"
import { parseUserRole } from "@/lib/auth/roles"
import { sessionUserFromRequest } from "@/lib/auth/request-auth"
import { getUserStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

type Params = { params: Promise<{ userId: string }> }

export async function PATCH(request: Request, context: Params) {
  await connection()
  try {
    const actor = await sessionUserFromRequest(request)
    if (!actor) return unauthorized()
    if (!canManageUsers(actor.role)) return forbidden()
    const { userId } = await context.params
    const body = await request.json().catch(() => ({}))
    const role = body.role === undefined ? undefined : parseUserRole(body.role)
    if (body.role !== undefined && !role) return jsonResponse({ ok: false, message: "Select a valid role." }, 400)
    const updated = await getUserStore().updateUser(userId, {
      username: body.username !== undefined ? String(body.username) : undefined,
      fullName: body.fullName !== undefined ? String(body.fullName) : undefined,
      email: body.email !== undefined ? String(body.email) : undefined,
      role: role || undefined,
      active: body.active !== undefined ? Boolean(body.active) : undefined,
    })
    if (!updated.ok) return jsonResponse(updated, 400)
    return jsonResponse(updated)
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) return jsonResponse({ ok: false, message: error.message }, 503)
    return jsonResponse({ ok: false, message: "Could not update user." }, 503)
  }
}

export async function DELETE(request: Request, context: Params) {
  await connection()
  try {
    const actor = await sessionUserFromRequest(request)
    if (!actor) return unauthorized()
    if (!canManageUsers(actor.role)) return forbidden()
    const { userId } = await context.params
    const url = new URL(request.url)
    const mode = url.searchParams.get("mode") === "deactivate" ? "deactivate" : "delete"
    const result = await getUserStore().deactivateOrDeleteUser(userId, mode)
    if (!result.ok) return jsonResponse(result, 400)
    return jsonResponse({ ok: true })
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) return jsonResponse({ ok: false, message: error.message }, 503)
    return jsonResponse({ ok: false, message: "Could not change user." }, 503)
  }
}