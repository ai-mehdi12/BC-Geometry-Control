import assert from "node:assert/strict"
import test from "node:test"
import { pingNeonDatabase } from "../src/lib/db/neon-sql"

test("pingNeonDatabase without DATABASE_URL fails closed", async () => {
  const previous = process.env.DATABASE_URL
  delete process.env.DATABASE_URL
  const result = await pingNeonDatabase(null)
  if (previous === undefined) delete process.env.DATABASE_URL
  else process.env.DATABASE_URL = previous
  assert.equal(result.ok, false)
  if (!result.ok) assert.match(result.message, /not configured/i)
})