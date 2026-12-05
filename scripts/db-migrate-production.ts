import { runPendingMigrations } from "../src/lib/db/migrate-sql"
import { assertNeonProductionTarget } from "../src/lib/db/neon-production-guard"

async function main() {
  try {
    const { host } = assertNeonProductionTarget()
    console.log(`Neon production DDL allowed (host: ${host}).`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const result = await runPendingMigrations()
  if (!result.ok) {
    console.error(`Migration failed${result.failedVersion ? ` at ${result.failedVersion}` : ""}: ${result.message}`)
    process.exit(1)
  }
  if (result.applied.length) console.log(`Applied: ${result.applied.join(", ")}`)
  if (result.skipped.length) console.log(`Skipped (already applied): ${result.skipped.join(", ")}`)
  if (!result.applied.length && !result.skipped.length) console.log("No migrations to apply.")
}

void main()