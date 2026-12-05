import { connection } from "next/server"
import { jsonResponse } from "@/lib/auth/http"
import { clearSessionCookieHeader, readSessionToken } from "@/lib/auth/request-auth"
import { getSessionStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

export async function POST(request: Request) {
  await connection()
  try {
    await getSessionStore().revokeSession(readSessionToken(request))
    return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookieHeader() })
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      return jsonResponse({ ok: false, message: error.message }, 503)
    }
    return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookieHeader() })
  }
}