import assert from "node:assert/strict"
import test from "node:test"
import { readPersistenceBackend } from "../src/lib/storage/persistence-mode"

test("persistence defaults to json", () => {
  assert.equal(readPersistenceBackend({}), "json")
  assert.equal(readPersistenceBackend({ BC_GEOMETRY_PERSISTENCE: "" }), "json")
  assert.equal(readPersistenceBackend({ BC_GEOMETRY_PERSISTENCE: "json" }), "json")
})

test("persistence neon when explicitly set", () => {
  assert.equal(readPersistenceBackend({ BC_GEOMETRY_PERSISTENCE: "neon" }), "neon")
})