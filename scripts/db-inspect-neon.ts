import { createNeonSql } from "../src/lib/db/neon-sql"

const APP_TABLES = [
  "schema_migrations",
  "projects",
  "users",
  "auth_sessions",
  "login_rate_limits",
  "casting_approvals",
  "survey_submissions",
  "form_traveller_records",
] as const

type AppTable = (typeof APP_TABLES)[number]

async function countTable(sql: NonNullable<ReturnType<typeof createNeonSql>>, table: AppTable) {
  switch (table) {
    case "schema_migrations":
      return sql`SELECT COUNT(*)::int AS count FROM schema_migrations`
    case "projects":
      return sql`SELECT COUNT(*)::int AS count FROM projects`
    case "users":
      return sql`SELECT COUNT(*)::int AS count FROM users`
    case "auth_sessions":
      return sql`SELECT COUNT(*)::int AS count FROM auth_sessions`
    case "login_rate_limits":
      return sql`SELECT COUNT(*)::int AS count FROM login_rate_limits`
    case "casting_approvals":
      return sql`SELECT COUNT(*)::int AS count FROM casting_approvals`
    case "survey_submissions":
      return sql`SELECT COUNT(*)::int AS count FROM survey_submissions`
    case "form_traveller_records":
      return sql`SELECT COUNT(*)::int AS count FROM form_traveller_records`
  }
}

async function main() {
  const sql = createNeonSql()
  if (!sql) {
    console.error("DATABASE_URL is not configured.")
    process.exit(1)
  }
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL!.replace(/^postgresql:/i, "http:")).hostname
    } catch {
      return "(unknown host)"
    }
  })()
  console.log(`Neon inspect (host: ${host})`)

  const existing = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
  `
  const names = new Set(existing.map((row) => String((row as { table_name?: string }).table_name || "")))

  if (!names.has("schema_migrations")) {
    console.log("  (no application schema yet — migrations will create it)")
  }

  for (const table of APP_TABLES) {
    if (!names.has(table)) {
      console.log(`  ${table}: (missing)`)
      continue
    }
    const rows = await countTable(sql, table)
    console.log(`  ${table}: ${Number((rows[0] as { count?: number })?.count ?? 0)}`)
  }
}

void main()