import { connection } from "next/server"
import { jsonResponse, unauthorized } from "@/lib/auth/http"
import { sessionUserFromRequest } from "@/lib/auth/request-auth"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

export async function GET(request: Request) {
  await connection()
  try {
    const user = await sessionUserFromRequest(request)
    if (!user) return unauthorized()
    return jsonResponse({ ok: true, user })
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      return jsonResponse({ ok: false, message: error.message }, 503)
    }
    return jsonResponse({ ok: false, message: "Session check failed." }, 503)
  }
}