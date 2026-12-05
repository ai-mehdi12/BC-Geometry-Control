import { connection } from "next/server"
import { canManageUsers } from "@/lib/auth/permissions"
import { forbidden, jsonResponse, unauthorized } from "@/lib/auth/http"
import { sessionUserFromRequest } from "@/lib/auth/request-auth"
import { getUserStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

type Params = { params: Promise<{ userId: string }> }

export async function POST(request: Request, context: Params) {
  await connection()
  try {
    const actor = await sessionUserFromRequest(request)
    if (!actor) return unauthorized()
    if (!canManageUsers(actor.role)) return forbidden()
    const { userId } = await context.params
    const body = await request.json().catch(() => ({}))
    const result = await getUserStore().resetUserPassword(userId, String(body.password || ""))
    if (!result.ok) return jsonResponse(result, 400)
    return jsonResponse({ ok: true })
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) return jsonResponse({ ok: false, message: error.message }, 503)
    return jsonResponse({ ok: false, message: "Could not reset password." }, 503)
  }
}