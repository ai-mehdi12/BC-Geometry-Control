/** Guards for Neon production branch DDL and data writes (never use development URL). */

export function neonConnectionHost(databaseUrl: string) {
  try {
    return new URL(databaseUrl.replace(/^postgresql:/i, "http:")).hostname.toLowerCase()
  } catch {
    throw new Error("DATABASE_URL is not a valid connection URL.")
  }
}

export function assertNeonProductionTarget(env: NodeJS.ProcessEnv = process.env) {
  const url = env.DATABASE_URL?.trim()
  if (!url) throw new Error("DATABASE_URL is not configured.")
  if (url === "[SENSITIVE]" || url.includes("[SENSITIVE]")) {
    throw new Error(
      "DATABASE_URL is a Vercel placeholder. Copy the Neon production branch connection string into .env.production.local (see docs/VERCEL.md).",
    )
  }
  const target = String(env.BC_GEOMETRY_NEON_TARGET || "").trim().toLowerCase()
  if (target !== "production") {
    throw new Error(
      "Refusing production Neon operation: set BC_GEOMETRY_NEON_TARGET=production and point DATABASE_URL at the production branch only.",
    )
  }
  const developmentUrl = String(env.DATABASE_URL_DEVELOPMENT || env.DATABASE_URL_DEV || "").trim()
  if (developmentUrl && developmentUrl === url) {
    throw new Error("Refusing production Neon operation: DATABASE_URL must not equal DATABASE_URL_DEVELOPMENT.")
  }
  if (developmentUrl && neonConnectionHost(developmentUrl) === neonConnectionHost(url)) {
    throw new Error(
      "Refusing production Neon operation: production host matches development host. Use a separate Neon branch URL.",
    )
  }
  return { host: neonConnectionHost(url), url }
}

export function assertNeonProductionBackupAcknowledged(env: NodeJS.ProcessEnv = process.env) {
  if (String(env.BC_GEOMETRY_PRODUCTION_BACKUP_ACK || "").trim() !== "1") {
    throw new Error(
      "Refusing production data import: set BC_GEOMETRY_PRODUCTION_BACKUP_ACK=1 after creating a Neon production branch snapshot.",
    )
  }
}

export function assertNeonProductionImportApproved(env: NodeJS.ProcessEnv = process.env) {
  if (String(env.BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE || "").trim() !== "1") {
    throw new Error(
      "Refusing production data import: set BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1 after backup and explicit approval.",
    )
  }
}

export function assertNeonProductionOverwriteIfPopulated(
  existingProjects: number,
  existingUsers: number,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (existingProjects === 0 && existingUsers === 0) return
  if (String(env.BC_GEOMETRY_PRODUCTION_OVERWRITE_EXISTING || "").trim() === "1") return
  throw new Error(
    `Refusing production import: database already has ${existingProjects} project(s) and ${existingUsers} user(s). ` +
      "Take a Neon backup, then set BC_GEOMETRY_PRODUCTION_OVERWRITE_EXISTING=1 only if upserting existing ids is intended.",
  )
}