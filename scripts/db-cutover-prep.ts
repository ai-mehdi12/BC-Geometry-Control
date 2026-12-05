/**
 * Pre-cutover: backup JSON, sync Neon from JSON if verify fails, clear session cookies file.
 * Does not set BC_GEOMETRY_PERSISTENCE (do that in .env.local before restarting the app).
 */
import { backupJsonPersistence } from "../src/lib/db/json-backup"
import { applyImportBundle } from "../src/lib/db/json-import-apply"
import { loadImportBundle } from "../src/lib/db/json-import-load"
import { defaultJsonImportPaths } from "../src/lib/db/json-import-plan"
import { verifyJsonImport } from "../src/lib/db/json-import-verify"
import { assertNeonDevelopmentDdlAllowed } from "../src/lib/db/neon-dev-guard"
import { clearAllSessions } from "../src/lib/auth/users-store"
import { neonSessionStore } from "../src/lib/db/neon-session-store"
import { readPersistenceBackend } from "../src/lib/storage/persistence-mode"

async function main() {
  try {
    assertNeonDevelopmentDdlAllowed()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const backup = backupJsonPersistence()
  if (!backup.ok) {
    console.error(backup.message)
    process.exit(1)
  }
  console.log(`JSON backup: ${backup.directory}`)

  let verify = await verifyJsonImport()
  if (!verify.ok) {
    console.warn("Neon data does not match JSON — running import --apply …")
    const loaded = loadImportBundle(defaultJsonImportPaths())
    if (!loaded.ok) {
      console.error(loaded.message)
      process.exit(1)
    }
    const applied = await applyImportBundle(loaded.bundle)
    if (!applied.ok) {
      console.error(`Import failed: ${applied.message}`)
      process.exit(1)
    }
    verify = await verifyJsonImport()
  }

  if (!verify.ok) {
    console.error("Verify still failing after import:")
    for (const mismatch of verify.mismatches) console.error(`- ${mismatch.message}`)
    process.exit(1)
  }

  console.log("db:verify-import passed.")
  if (readPersistenceBackend() === "neon") {
    await neonSessionStore.clearAllSessions()
    console.log("Cleared Neon auth_sessions (users must sign in again).")
  }
  await clearAllSessions()
  console.log("Cleared local auth-sessions.json.")
  console.log("Next: set BC_GEOMETRY_PERSISTENCE=neon in .env.local and restart `npm run dev`.")
}

void main()