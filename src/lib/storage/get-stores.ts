import "server-only"
import { jsonLoginRateLimiter, neonLoginRateLimiter } from "../auth/login-rate-limit"
import type { LoginRateLimiter } from "../auth/login-rate-limit"
import { jsonSessionStore } from "../auth/json-session-store"
import type { SessionStore } from "../auth/session-store"
import { jsonUserStore } from "../auth/json-user-store"
import type { UserStore } from "../auth/user-store"
import { neonProjectStore } from "../db/neon-project-store"
import { neonSessionStore } from "../db/neon-session-store"
import { neonUserStore } from "../db/neon-user-store"
import { jsonProjectStore } from "./json-project-store"
import { assertPersistenceReady } from "./persistence-guard"
import { readPersistenceBackend } from "./persistence-mode"
import type { ProjectStore } from "./project-store"

/** Central backend selection (`BC_GEOMETRY_PERSISTENCE`, default `json`). */
export function getProjectStore(): ProjectStore {
  assertPersistenceReady()
  return readPersistenceBackend() === "neon" ? neonProjectStore : jsonProjectStore
}

export function getUserStore(): UserStore {
  assertPersistenceReady()
  return readPersistenceBackend() === "neon" ? neonUserStore : jsonUserStore
}

export function getSessionStore(): SessionStore {
  assertPersistenceReady()
  return readPersistenceBackend() === "neon" ? neonSessionStore : jsonSessionStore
}

export function getLoginRateLimiter(): LoginRateLimiter {
  assertPersistenceReady()
  return readPersistenceBackend() === "neon" ? neonLoginRateLimiter : jsonLoginRateLimiter
}