import assert from "node:assert/strict"
import test from "node:test"
import { generateSessionToken, hashSessionToken, readSessionTtlHours } from "../src/lib/auth/session-token"

test("session token hashing is stable and uses optional secret", () => {
  const token = generateSessionToken()
  assert.notEqual(token.length, 0)
  const a = hashSessionToken(token, { BC_GEOMETRY_SESSION_SECRET: "pepper" })
  const b = hashSessionToken(token, { BC_GEOMETRY_SESSION_SECRET: "pepper" })
  const c = hashSessionToken(token, {})
  assert.equal(a, b)
  assert.notEqual(a, c)
})

test("session ttl hours default and bounds", () => {
  assert.equal(readSessionTtlHours({}), 12)
  assert.equal(readSessionTtlHours({ BC_GEOMETRY_SESSION_TTL_HOURS: "24" }), 24)
  assert.equal(readSessionTtlHours({ BC_GEOMETRY_SESSION_TTL_HOURS: "0" }), 12)
})