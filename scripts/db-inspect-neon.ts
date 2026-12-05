import { createNeonSql } from "../src/lib/db/neon-sql"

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

  const counts = {
    schema_migrations: (await sql`SELECT COUNT(*)::int AS count FROM schema_migrations`)[0],
    projects: (await sql`SELECT COUNT(*)::int AS count FROM projects`)[0],
    users: (await sql`SELECT COUNT(*)::int AS count FROM users`)[0],
    auth_sessions: (await sql`SELECT COUNT(*)::int AS count FROM auth_sessions`)[0],
    login_rate_limits: (await sql`SELECT COUNT(*)::int AS count FROM login_rate_limits`)[0],
    casting_approvals: (await sql`SELECT COUNT(*)::int AS count FROM casting_approvals`)[0],
    survey_submissions: (await sql`SELECT COUNT(*)::int AS count FROM survey_submissions`)[0],
    form_traveller_records: (await sql`SELECT COUNT(*)::int AS count FROM form_traveller_records`)[0],
  }

  for (const [table, row] of Object.entries(counts)) {
    console.log(`  ${table}: ${Number((row as { count?: number })?.count ?? 0)}`)
  }
}

void main()