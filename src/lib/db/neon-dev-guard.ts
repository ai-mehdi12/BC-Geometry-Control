const DEFAULT_BLOCKED_HOST_SNIPPETS = ["-prod.", ".prod.", "production"]

/** Confirms DATABASE_URL is set and operator opted into development-branch DDL. */
export function assertNeonDevelopmentDdlAllowed(env: NodeJS.ProcessEnv = process.env) {
  const url = env.DATABASE_URL?.trim() || null
  if (!url) {
    throw new Error("DATABASE_URL is not configured.")
  }
  const target = String(env.BC_GEOMETRY_NEON_TARGET || "").trim().toLowerCase()
  if (target !== "development") {
    throw new Error(
      "Refusing Neon DDL: set BC_GEOMETRY_NEON_TARGET=development (e.g. in .env.local) to confirm this connection is the development branch.",
    )
  }
  const extraBlocked = String(env.BC_GEOMETRY_NEON_BLOCKED_HOST_SNIPPETS || "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
  const blocked = [...DEFAULT_BLOCKED_HOST_SNIPPETS, ...extraBlocked]
  let host = ""
  try {
    host = new URL(url.replace(/^postgresql:/i, "http:")).hostname.toLowerCase()
  } catch {
    throw new Error("DATABASE_URL is not a valid connection URL.")
  }
  for (const snippet of blocked) {
    if (host.includes(snippet)) {
      throw new Error(
        `Refusing Neon DDL: host "${host}" matches blocked pattern "${snippet}". Use the development branch URL.`,
      )
    }
  }
  return { host }
}