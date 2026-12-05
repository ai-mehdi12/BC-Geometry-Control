import assert from "node:assert/strict"
import test from "node:test"
import { listMigrationFiles, splitSqlStatements } from "../src/lib/db/migrate-sql"
import { EXPECTED_SCHEMA_TABLES } from "../src/lib/db/schema-catalog"

test("splitSqlStatements ignores comments and splits on semicolons", () => {
  const statements = splitSqlStatements(`
-- comment
CREATE TABLE IF NOT EXISTS foo (id INT);
CREATE TABLE IF NOT EXISTS bar (id INT);
`)
  assert.equal(statements.length, 2)
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS foo/)
})

test("migration files exist and mention expected tables", () => {
  const files = listMigrationFiles()
  assert.ok(files.some((file) => file.version === "001_initial_schema"))
  assert.ok(files.some((file) => file.version === "003_auth_sessions"))
  const initial = files.find((file) => file.version === "001_initial_schema")!.sql
  const auth = files.find((file) => file.version === "003_auth_sessions")!.sql
  for (const table of EXPECTED_SCHEMA_TABLES) {
    const sql = table === "auth_sessions" || table === "login_rate_limits" ? auth : initial
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`, "i"))
  }
})