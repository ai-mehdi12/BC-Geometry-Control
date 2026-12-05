/**
 * JSON → Neon import. Default is dry-run inventory only.
 * --apply runs a transactional import (development branch guard required).
 */
import { applyImportBundle } from "../src/lib/db/json-import-apply"
import { buildJsonImportPlan, defaultJsonImportPaths } from "../src/lib/db/json-import-plan"
import { loadImportBundle } from "../src/lib/db/json-import-load"
import { validateImportBundle } from "../src/lib/db/json-import-validate"
import { assertNeonDevelopmentDdlAllowed } from "../src/lib/db/neon-dev-guard"

const args = process.argv.slice(2)
const apply = args.includes("--apply")

async function main() {
  const paths = defaultJsonImportPaths()
  const plan = buildJsonImportPlan(paths)

  console.log(apply ? "BC Geometry JSON import (--apply)" : "BC Geometry JSON import plan (dry-run)")
  console.log(JSON.stringify(plan.counts, null, 2))
  console.log(`Checksums: shared-project=${plan.checksums.sharedProjectSha256.slice(0, 12)}… users=${plan.checksums.usersSha256.slice(0, 12)}…`)
  if (plan.projectChecksums.length) {
    console.log("Per-project canonical SHA-256:")
    for (const row of plan.projectChecksums) console.log(`  ${row.projectId}: ${row.recordSha256.slice(0, 16)}…`)
  }
  if (plan.warnings.length) {
    console.warn("Warnings:")
    for (const warning of plan.warnings) console.warn(`- ${warning}`)
  }

  const loaded = loadImportBundle(paths)
  if (!loaded.ok) {
    console.error(loaded.message)
    process.exit(1)
  }

  const validation = validateImportBundle(loaded.bundle)
  if (!validation.ok) {
    console.error("Import validation failed:")
    for (const issue of validation.issues) {
      const scope = [issue.projectId, issue.bcmKey, issue.nodeId].filter(Boolean).join(" / ")
      console.error(`- [${issue.code}]${scope ? ` (${scope})` : ""} ${issue.message}`)
    }
    process.exit(1)
  }

  if (!apply) {
    console.log("Validation passed. Dry-run only — re-run with --apply to import into Neon (development branch).")
    return
  }

  try {
    assertNeonDevelopmentDdlAllowed()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const result = await applyImportBundle(loaded.bundle)
  if (!result.ok) {
    console.error(`Import failed: ${result.message}`)
    process.exit(1)
  }

  console.log("Import succeeded.")
  console.log(`Imported: ${JSON.stringify(result.imported)}`)
  console.log(`Skipped: ${JSON.stringify(result.skipped)}`)
  console.log(`Failed: ${result.failed}`)
}

void main()