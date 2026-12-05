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
  const target = String(env.BC_GEOMETRY_NEON_TARGET || "").trim().toLowerCase()
  if (target !== "production") {
    throw new Error(
      "Refusing production Neon operation: set BC_GEOMETRY_NEON_TARGET=production and point DATABASE_URL at the production branch only.",
    )
  }
  const developmentUrl = String(env.DATABASE_URL_DEVELOPMENT || "").trim()
  if (developmentUrl && developmentUrl === url) {
    throw new Error("Refusing production Neon operation: DATABASE_URL must not equal DATABASE_URL_DEVELOPMENT.")
  }
  return { host: neonConnectionHost(url), url }
}

export function assertNeonProductionImportApproved(env: NodeJS.ProcessEnv = process.env) {
  if (String(env.BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE || "").trim() !== "1") {
    throw new Error(
      "Refusing production data import: set BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1 after backup and explicit approval.",
    )
  }
}