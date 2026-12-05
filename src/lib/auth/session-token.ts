import { createHash, randomBytes } from "node:crypto"

export function readSessionTtlHours(env: NodeJS.ProcessEnv = process.env) {
  const raw = Number(env.BC_GEOMETRY_SESSION_TTL_HOURS)
  if (Number.isFinite(raw) && raw > 0 && raw <= 24 * 30) return Math.floor(raw)
  return 12
}

/** Opaque bearer token sent only in the HttpOnly cookie (never stored verbatim server-side). */
export function generateSessionToken() {
  return randomBytes(32).toString("base64url")
}

export function hashSessionToken(token: string, env: NodeJS.ProcessEnv = process.env) {
  const secret = String(env.BC_GEOMETRY_SESSION_SECRET || "").trim()
  const material = secret ? `${secret}:${token}` : token
  return createHash("sha256").update(material, "utf8").digest("hex")
}