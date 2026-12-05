export type PersistenceBackend = "json" | "neon"

const VALID: PersistenceBackend[] = ["json", "neon"]

/** Runtime persistence backend. Default `json` until Step 5B cutover. */
export function readPersistenceBackend(env: NodeJS.ProcessEnv = process.env): PersistenceBackend {
  const raw = String(env.BC_GEOMETRY_PERSISTENCE || "json").trim().toLowerCase()
  return VALID.includes(raw as PersistenceBackend) ? (raw as PersistenceBackend) : "json"
}

export function persistenceUsesNeon(env: NodeJS.ProcessEnv = process.env) {
  return readPersistenceBackend(env) === "neon"
}