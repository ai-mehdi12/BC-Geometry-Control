import { verifyJsonImport } from "../src/lib/db/json-import-verify"
import { assertNeonDevelopmentDdlAllowed } from "../src/lib/db/neon-dev-guard"

async function main() {
  try {
    assertNeonDevelopmentDdlAllowed()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const result = await verifyJsonImport()
  if (result.counts) {
    console.log("Expected counts:", JSON.stringify(result.counts.expected))
    console.log("Database counts:", JSON.stringify(result.counts.database))
  }

  if (!result.ok) {
    console.error("Import verification failed:")
    for (const mismatch of result.mismatches) {
      const id = mismatch.projectId || mismatch.userId || ""
      console.error(`- [${mismatch.kind}]${id ? ` ${id}` : ""} ${mismatch.message}`)
    }
    process.exit(1)
  }

  console.log("Import verification succeeded.")
  console.log(`Projects verified: ${result.projectsVerified}`)
  console.log(`Users verified: ${result.usersVerified}`)
}

void main()