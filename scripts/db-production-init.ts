/**
 * Production Neon init: inspect → migrate → verify-schema → import (optional).
 * Requires .env.production.local with real DATABASE_URL (not Vercel [SENSITIVE] placeholder).
 */
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"

const root = process.cwd()
const productionEnv = path.join(root, ".env.production.local")
const localEnv = path.join(root, ".env.local")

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

if (!fs.existsSync(productionEnv)) {
  console.error("Missing .env.production.local. Paste Neon production DATABASE_URL (see docs/VERCEL.md).")
  process.exit(1)
}

const PRODUCTION_ENV_KEYS = new Set([
  "DATABASE_URL",
  "BC_GEOMETRY_NEON_TARGET",
  "BC_GEOMETRY_PERSISTENCE",
  "BC_GEOMETRY_SESSION_SECRET",
  "BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE",
  "BC_GEOMETRY_PRODUCTION_OVERWRITE_EXISTING",
])

const env = { ...process.env }
if (fs.existsSync(productionEnv)) {
  for (const line of fs.readFileSync(productionEnv, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (!match || !PRODUCTION_ENV_KEYS.has(match[1]!)) continue
    let value = match[2]!.trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    env[match[1]!] = value
  }
}

const devUrl = readEnvValue(localEnv, "DATABASE_URL")
if (devUrl) env.DATABASE_URL_DEVELOPMENT = devUrl

const applyImport = process.argv.includes("--import")

function run(script: string, extraArgs: string[] = []) {
  const result = spawnSync(process.execPath, ["--import", "tsx", script, ...extraArgs], {
    cwd: root,
    env,
    stdio: "inherit",
    shell: false,
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

async function main() {
  const { assertNeonProductionTarget, neonConnectionHost } = await import("../src/lib/db/neon-production-guard")
  const devHost = env.DATABASE_URL_DEVELOPMENT ? neonConnectionHost(env.DATABASE_URL_DEVELOPMENT) : "(not set)"
  const { host: prodHost } = assertNeonProductionTarget(env)
  console.log(`Development host (reference): ${devHost}`)
  console.log(`Production host: ${prodHost}`)

  run("scripts/db-inspect-neon.ts")
  run("scripts/db-migrate-production.ts")
  run("scripts/db-verify-schema.ts")

  if (!applyImport) {
    run("scripts/db-import-json-production.ts")
    console.log("Schema ready. After Neon backup: BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1 npm run db:production:init -- --import")
    return
  }

  env.BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE = "1"
  run("scripts/db-import-json-production.ts", ["--apply"])
  console.log("Production init complete (sessions and rate limits were not imported).")
}

void main()