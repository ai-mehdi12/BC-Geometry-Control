/**
 * Development utility: load .env.local and run SELECT 1 against Neon.
 * Does not print DATABASE_URL or credentials.
 */
import { pingNeonDatabase } from "../src/lib/db/neon-sql"

async function main() {
  const result = await pingNeonDatabase()
  if (result.ok) {
    console.log("Neon connectivity check succeeded (SELECT 1).")
    process.exit(0)
  }
  console.error(`Neon connectivity check failed: ${result.message}`)
  process.exit(1)
}

void main()