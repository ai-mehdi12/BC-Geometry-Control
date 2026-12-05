import { readDatabaseUrl } from "../db/neon-sql"
import { readPersistenceBackend } from "./persistence-mode"

export class PersistenceUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PersistenceUnavailableError"
  }
}

/** Fail closed when Neon is selected but not configured (no silent JSON fallback). */
export function assertPersistenceReady(env: NodeJS.ProcessEnv = process.env) {
  if (readPersistenceBackend(env) !== "neon") return
  if (!readDatabaseUrl()) {
    throw new PersistenceUnavailableError(
      "BC_GEOMETRY_PERSISTENCE=neon but DATABASE_URL is not configured. Set DATABASE_URL or switch persistence to json.",
    )
  }
}