/**
 * Import verified JSON snapshot into Neon production (not sessions).
 * Requires BC_GEOMETRY_NEON_TARGET=production, production DATABASE_URL,
 * and BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1.
 */
import { applyImportBundle } from "../src/lib/db/json-import-apply"
import { buildJsonImportPlan, defaultJsonImportPaths } from "../src/lib/db/json-import-plan"
import { loadImportBundle } from "../src/lib/db/json-import-load"
import { validateImportBundle } from "../src/lib/db/json-import-validate"
import { verifyJsonImport } from "../src/lib/db/json-import-verify"
import {
  assertNeonProductionImportApproved,
  assertNeonProductionOverwriteIfPopulated,
  assertNeonProductionTarget,
} from "../src/lib/db/neon-production-guard"
import { createNeonSql } from "../src/lib/db/neon-sql"

const apply = process.argv.includes("--apply")

async function main() {
  try {
    const { host } = assertNeonProductionTarget()
    if (apply) assertNeonProductionImportApproved()
    console.log(`Production import target (host: ${host})${apply ? " --apply" : " (dry-run)"}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const paths = defaultJsonImportPaths()
  const plan = buildJsonImportPlan(paths)
  console.log(JSON.stringify(plan.counts, null, 2))

  const loaded = loadImportBundle(paths)
  if (!loaded.ok) {
    console.error(loaded.message)
    process.exit(1)
  }

  const validation = validateImportBundle(loaded.bundle)
  if (!validation.ok) {
    console.error("Import validation failed.")
    process.exit(1)
  }

  console.log("Using local JSON snapshot (run db:verify-import against development Neon before promoting).")

  const sql = createNeonSql()
  if (!sql) {
    console.error("DATABASE_URL is not configured.")
    process.exit(1)
  }
  const projectRows = await sql`SELECT COUNT(*)::int AS count FROM projects`
  const userRows = await sql`SELECT COUNT(*)::int AS count FROM users`
  const existingProjects = Number((projectRows[0] as { count?: number })?.count || 0)
  const existingUsers = Number((userRows[0] as { count?: number })?.count || 0)
  console.log(`Production before import: projects=${existingProjects} users=${existingUsers}`)
  if (apply) assertNeonProductionOverwriteIfPopulated(existingProjects, existingUsers)

  if (!apply) {
    console.log("Dry-run complete. Re-run with --apply to write to production.")
    return
  }

  const applied = await applyImportBundle(loaded.bundle)
  if (!applied.ok) {
    console.error(applied.message)
    process.exit(1)
  }
  console.log("Production import finished.", applied.imported)
  const post = await verifyJsonImport(paths)
  if (!post.ok) {
    console.error("Post-import verify failed:")
    for (const mismatch of post.mismatches) console.error(`- ${mismatch.message}`)
    process.exit(1)
  }
  console.log("Post-import verify passed.")
}

void main()