/**
 * Copy application data from Neon development → production (read-only on dev).
 * Does not import sessions or login rate limits. Does not use on-disk JSON.
 */
import fs from "node:fs"
import path from "node:path"
import { applyImportBundle } from "../src/lib/db/json-import-apply"
import { buildImportCountsFromBundle, projectChecksumsFromBundle } from "../src/lib/db/json-import-plan"
import { validateImportBundle } from "../src/lib/db/json-import-validate"
import { verifyImportBundle } from "../src/lib/db/json-import-verify"
import { loadImportBundleFromNeon } from "../src/lib/db/neon-export-bundle"
import {
  assertNeonProductionBackupAcknowledged,
  assertNeonProductionImportApproved,
  assertNeonProductionOverwriteIfPopulated,
  assertNeonProductionTarget,
  neonConnectionHost,
} from "../src/lib/db/neon-production-guard"
import { createNeonSql } from "../src/lib/db/neon-sql"
import { USER_ROLES } from "../src/lib/auth/roles"

const root = process.cwd()
const localEnv = path.join(root, ".env.local")
const productionEnv = path.join(root, ".env.production.local")

function readEnvValue(file: string, key: string) {
  if (!fs.existsSync(file)) return ""
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (!match || match[1] !== key) continue
    let value = match[2]!.trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    return value
  }
  return ""
}

function productionProcessEnv(importApprove: boolean, backupAck: boolean) {
  const env = { ...process.env }
  const keys = [
    "DATABASE_URL",
    "BC_GEOMETRY_NEON_TARGET",
    "BC_GEOMETRY_PERSISTENCE",
    "BC_GEOMETRY_SESSION_SECRET",
    "BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE",
    "BC_GEOMETRY_PRODUCTION_BACKUP_ACK",
    "BC_GEOMETRY_PRODUCTION_OVERWRITE_EXISTING",
  ] as const
  for (const key of keys) {
    const value = readEnvValue(productionEnv, key)
    if (value) env[key] = value
  }
  if (importApprove) env.BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE = "1"
  if (backupAck) env.BC_GEOMETRY_PRODUCTION_BACKUP_ACK = "1"
  const devUrl = readEnvValue(localEnv, "DATABASE_URL")
  if (devUrl) env.DATABASE_URL_DEVELOPMENT = devUrl
  return env
}

async function productionRowCounts(databaseUrl: string) {
  const sql = createNeonSql(databaseUrl)
  if (!sql) throw new Error("Production DATABASE_URL is not configured.")
  const one = async (table: "projects" | "users" | "auth_sessions" | "login_rate_limits") => {
    switch (table) {
      case "projects":
        return Number((await sql`SELECT COUNT(*)::int AS count FROM projects`)[0]?.count || 0)
      case "users":
        return Number((await sql`SELECT COUNT(*)::int AS count FROM users`)[0]?.count || 0)
      case "auth_sessions":
        return Number((await sql`SELECT COUNT(*)::int AS count FROM auth_sessions`)[0]?.count || 0)
      case "login_rate_limits":
        return Number((await sql`SELECT COUNT(*)::int AS count FROM login_rate_limits`)[0]?.count || 0)
    }
  }
  return {
    projects: await one("projects"),
    users: await one("users"),
    auth_sessions: await one("auth_sessions"),
    login_rate_limits: await one("login_rate_limits"),
  }
}

const apply = process.argv.includes("--apply")

async function main() {
  const devUrl = readEnvValue(localEnv, "DATABASE_URL")
  if (!devUrl || devUrl.includes("[SENSITIVE]")) {
    console.error("Missing development DATABASE_URL in .env.local")
    process.exit(1)
  }
  if (!fs.existsSync(productionEnv)) {
    console.error("Missing .env.production.local")
    process.exit(1)
  }

  let prodHost: string
  let prodUrl: string
  try {
    const prodEnv = productionProcessEnv(apply, apply)
    ;({ host: prodHost, url: prodUrl } = assertNeonProductionTarget(prodEnv))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const devHost = neonConnectionHost(devUrl)
  console.log(`Development source host: ${devHost}`)
  console.log(`Production target host: ${prodHost}`)
  if (devHost === prodHost) {
    console.error("Refusing promote: development and production hosts match.")
    process.exit(1)
  }

  const exported = await loadImportBundleFromNeon(devUrl)
  if (!exported.ok) {
    console.error(exported.message)
    process.exit(1)
  }
  const bundle = exported.bundle

  const validation = validateImportBundle(bundle)
  if (!validation.ok) {
    console.error("Export validation failed:")
    for (const issue of validation.issues) console.error(`- ${issue.code}: ${issue.message}`)
    process.exit(1)
  }

  const counts = buildImportCountsFromBundle(bundle)
  console.log("Development snapshot counts:", JSON.stringify(counts, null, 2))

  const roles: Record<string, number> = Object.fromEntries(USER_ROLES.map((role) => [role, 0]))
  for (const user of bundle.users) roles[user.role] = (roles[user.role] || 0) + 1
  console.log("Users by role:", JSON.stringify(roles))

  const checksums = projectChecksumsFromBundle(bundle)
  for (const row of checksums) {
    console.log(`  project ${row.projectId}: ${row.recordSha256.slice(0, 16)}…`)
  }

  const devSelfVerify = await verifyImportBundle(bundle, devUrl)
  if (!devSelfVerify.ok) {
    console.error("Development self-verify failed (export inconsistent with Neon):")
    for (const mismatch of devSelfVerify.mismatches) console.error(`- ${mismatch.message}`)
    process.exit(1)
  }
  console.log(`Development self-verify: ${devSelfVerify.projectsVerified} projects, ${devSelfVerify.usersVerified} users.`)

  const prodCounts = await productionRowCounts(prodUrl)
  console.log("Production before import:", JSON.stringify(prodCounts))
  if (prodCounts.auth_sessions > 0 || prodCounts.login_rate_limits > 0) {
    console.error("Production has auth_sessions or login_rate_limits rows. Stop and investigate.")
    process.exit(1)
  }

  try {
    assertNeonProductionOverwriteIfPopulated(prodCounts.projects, prodCounts.users, productionProcessEnv(false, false))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  if (!apply) {
    console.log("Dry-run complete. After Neon production snapshot:")
    console.log("  BC_GEOMETRY_PRODUCTION_BACKUP_ACK=1 BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1 npm run db:promote:neon -- --apply")
    return
  }

  try {
    assertNeonProductionBackupAcknowledged(productionProcessEnv(true, true))
    assertNeonProductionImportApproved(productionProcessEnv(true, true))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const applied = await applyImportBundle(bundle, prodUrl)
  if (!applied.ok) {
    console.error(applied.message)
    process.exit(1)
  }
  console.log("Production import applied.", applied.imported)

  const post = await verifyImportBundle(bundle, prodUrl)
  if (post.counts) {
    console.log("Expected counts:", JSON.stringify(post.counts.expected))
    console.log("Production counts:", JSON.stringify(post.counts.database))
  }
  if (!post.ok) {
    console.error("Production verify failed:")
    for (const mismatch of post.mismatches) console.error(`- [${mismatch.kind}] ${mismatch.message}`)
    process.exit(1)
  }

  console.log(`Production verify passed: ${post.projectsVerified} projects, ${post.usersVerified} users.`)
  const after = await productionRowCounts(prodUrl)
  console.log("Production after import:", JSON.stringify(after))
  console.log("Sessions and rate limits were not copied; production users must sign in again.")
}

void main()