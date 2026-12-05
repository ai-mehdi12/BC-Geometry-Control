import assert from "node:assert/strict"
import test from "node:test"
import { assertPersistenceReady, PersistenceUnavailableError } from "../src/lib/storage/persistence-guard"

test("assertPersistenceReady allows json without DATABASE_URL", () => {
  assert.doesNotThrow(() => assertPersistenceReady({ BC_GEOMETRY_PERSISTENCE: "json" }))
})

test("assertPersistenceReady rejects neon without DATABASE_URL", () => {
  assert.throws(
    () => assertPersistenceReady({ BC_GEOMETRY_PERSISTENCE: "neon", DATABASE_URL: "" }),
    PersistenceUnavailableError,
  )
})