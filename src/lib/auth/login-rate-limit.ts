import fs from "node:fs"
import path from "node:path"
import { createNeonSql, readDatabaseUrl } from "../db/neon-sql"

export type LoginRateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number }

export interface LoginRateLimiter {
  readonly backend: "json" | "neon"
  check(bucketKey: string): Promise<LoginRateLimitResult>
  recordFailure(bucketKey: string): Promise<void>
  recordSuccess(bucketKey: string): Promise<void>
}

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = 8
const LOCK_MS = 15 * 60 * 1000

function normalizeBucketKey(username: string, clientKey: string) {
  const user = String(username || "").trim().toLowerCase()
  const client = String(clientKey || "").trim().slice(0, 120) || "unknown"
  // US-ASCII unit separator — safe in Postgres TEXT (null bytes are not).
  return `${user}\u001f${client}`
}

export function loginBucketKey(username: string, clientKey: string) {
  return normalizeBucketKey(username, clientKey)
}

export function readLoginClientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown"
  const realIp = request.headers.get("x-real-ip")
  if (realIp) return realIp.trim()
  return "local"
}

function retryAfterSeconds(lockedUntil: Date) {
  return Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 1000))
}

function evaluateRow(row: { failed_attempts: number; window_started_at: string; locked_until: string | null }) {
  const now = Date.now()
  const lockedUntil = row.locked_until ? new Date(row.locked_until) : null
  if (lockedUntil && lockedUntil.getTime() > now) {
    return { allowed: false as const, retryAfterSeconds: retryAfterSeconds(lockedUntil) }
  }
  return { allowed: true as const }
}

const rateLimitFilePath = path.join(process.cwd(), "data", "login-rate-limits.json")

type RateLimitRow = {
  failedAttempts: number
  windowStartedAt: string
  lockedUntil: string | null
}

function readRateFile(): Record<string, RateLimitRow> {
  try {
    const parsed = JSON.parse(fs.readFileSync(rateLimitFilePath, "utf8")) as { buckets?: Record<string, RateLimitRow> }
    return parsed.buckets && typeof parsed.buckets === "object" ? parsed.buckets : {}
  } catch {
    return {}
  }
}

function writeRateFile(buckets: Record<string, RateLimitRow>) {
  fs.mkdirSync(path.dirname(rateLimitFilePath), { recursive: true })
  const temporary = `${rateLimitFilePath}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({ buckets }, null, 2))
  fs.renameSync(temporary, rateLimitFilePath)
}

export function createJsonLoginRateLimiter(): LoginRateLimiter {
  return {
    backend: "json",

    async check(bucketKey) {
      const buckets = readRateFile()
      const row = buckets[bucketKey]
      if (!row) return { allowed: true }
      return evaluateRow({
        failed_attempts: row.failedAttempts,
        window_started_at: row.windowStartedAt,
        locked_until: row.lockedUntil,
      })
    },

    async recordFailure(bucketKey) {
      const buckets = readRateFile()
      const now = new Date()
      const existing = buckets[bucketKey]
      let failedAttempts = 1
      let windowStartedAt = now.toISOString()
      let lockedUntil: string | null = null
      if (existing && now.getTime() - new Date(existing.windowStartedAt).getTime() <= WINDOW_MS) {
        failedAttempts = existing.failedAttempts + 1
        windowStartedAt = existing.windowStartedAt
      }
      if (failedAttempts >= MAX_FAILURES) {
        lockedUntil = new Date(now.getTime() + LOCK_MS).toISOString()
        failedAttempts = 0
        windowStartedAt = now.toISOString()
      }
      buckets[bucketKey] = { failedAttempts, windowStartedAt, lockedUntil }
      writeRateFile(buckets)
    },

    async recordSuccess(bucketKey) {
      const buckets = readRateFile()
      if (!buckets[bucketKey]) return
      delete buckets[bucketKey]
      writeRateFile(buckets)
    },
  }
}

export function createNeonLoginRateLimiter(databaseUrl = readDatabaseUrl()): LoginRateLimiter {
  const url = databaseUrl

  function getSql() {
    const client = createNeonSql(url)
    if (!client) throw new Error("DATABASE_URL is not configured.")
    return client
  }

  return {
    backend: "neon",

    async check(bucketKey) {
      const sql = getSql()
      const rows = await sql`
        SELECT failed_attempts, window_started_at, locked_until
        FROM login_rate_limits
        WHERE bucket_key = ${bucketKey}
        LIMIT 1
      `
      const row = rows[0] as
        | { failed_attempts?: number; window_started_at?: string; locked_until?: string | null }
        | undefined
      if (!row) return { allowed: true }
      return evaluateRow({
        failed_attempts: Number(row.failed_attempts) || 0,
        window_started_at: String(row.window_started_at),
        locked_until: row.locked_until ? String(row.locked_until) : null,
      })
    },

    async recordFailure(bucketKey) {
      const sql = getSql()
      const now = new Date()
      const rows = await sql`
        SELECT failed_attempts, window_started_at, locked_until
        FROM login_rate_limits
        WHERE bucket_key = ${bucketKey}
        LIMIT 1
      `
      const existing = rows[0] as
        | { failed_attempts?: number; window_started_at?: string; locked_until?: string | null }
        | undefined
      let failedAttempts = 1
      let windowStartedAt = now
      let lockedUntil: Date | null = null
      if (existing?.window_started_at) {
        const windowStart = new Date(String(existing.window_started_at))
        if (now.getTime() - windowStart.getTime() <= WINDOW_MS) {
          failedAttempts = (Number(existing.failed_attempts) || 0) + 1
          windowStartedAt = windowStart
        }
      }
      if (failedAttempts >= MAX_FAILURES) {
        lockedUntil = new Date(now.getTime() + LOCK_MS)
        failedAttempts = 0
        windowStartedAt = now
      }
      await sql`
        INSERT INTO login_rate_limits (bucket_key, failed_attempts, window_started_at, locked_until)
        VALUES (
          ${bucketKey},
          ${failedAttempts},
          ${windowStartedAt.toISOString()},
          ${lockedUntil ? lockedUntil.toISOString() : null}
        )
        ON CONFLICT (bucket_key) DO UPDATE SET
          failed_attempts = EXCLUDED.failed_attempts,
          window_started_at = EXCLUDED.window_started_at,
          locked_until = EXCLUDED.locked_until
      `
    },

    async recordSuccess(bucketKey) {
      const sql = getSql()
      await sql`DELETE FROM login_rate_limits WHERE bucket_key = ${bucketKey}`
    },
  }
}

export const jsonLoginRateLimiter = createJsonLoginRateLimiter()
export const neonLoginRateLimiter = createNeonLoginRateLimiter()