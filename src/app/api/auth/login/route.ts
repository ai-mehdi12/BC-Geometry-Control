import { connection } from "next/server"
import { jsonResponse } from "@/lib/auth/http"
import { loginBucketKey, readLoginClientKey } from "@/lib/auth/login-rate-limit"
import { sessionCookieHeader } from "@/lib/auth/request-auth"
import { getLoginRateLimiter, getSessionStore, getUserStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

export async function POST(request: Request) {
  await connection()
  try {
    const body = await request.json().catch(() => ({}))
    const username = String(body.username || "")
    const password = String(body.password || "")
    const bucketKey = loginBucketKey(username, readLoginClientKey(request))
    const limiter = getLoginRateLimiter()
    const allowed = await limiter.check(bucketKey)
    if (!allowed.allowed) {
      return jsonResponse(
        { ok: false, message: `Too many failed sign-in attempts. Try again in ${allowed.retryAfterSeconds} seconds.` },
        429,
      )
    }
    const user = await getUserStore().authenticateUsernamePassword(username, password)
    if (!user) {
      await limiter.recordFailure(bucketKey)
      return jsonResponse({ ok: false, message: "Invalid username or password." }, 401)
    }
    const [session] = await Promise.all([getSessionStore().createSession(user.id), limiter.recordSuccess(bucketKey)])
    return jsonResponse(
      { ok: true, user: { id: user.id, username: user.username, fullName: user.fullName, email: user.email, role: user.role } },
      200,
      { "Set-Cookie": sessionCookieHeader(session.token, session.expiresAt) },
    )
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      return jsonResponse({ ok: false, message: error.message }, 503)
    }
    const message = error instanceof Error ? error.message : "Login failed."
    return jsonResponse({ ok: false, message }, 503)
  }
}