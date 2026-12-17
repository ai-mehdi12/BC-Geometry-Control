import assert from "node:assert/strict"
import test from "node:test"
import { sessionUserFromJoinedRow } from "../src/lib/auth/session-row"

const now = Date.parse("2026-12-17T00:00:00.000Z")

test("a current active session returns the user and keeps the session", () => {
  const decision = sessionUserFromJoinedRow({
    id: "usr_1",
    username: "sup1",
    full_name: "Supervisor",
    email: "sup@example.com",
    role: "supervisor",
    active: true,
    expires_at: "2026-12-18T00:00:00.000Z",
    revoked_at: null,
  }, now)
  assert.equal(decision.dropSession, false)
  assert.equal(decision.user?.role, "SUPERVISOR")
  assert.equal(decision.user?.username, "sup1")
})

test("an expired session is dropped and an inactive or revoked user is not", () => {
  const expired = sessionUserFromJoinedRow({
    id: "usr_1",
    role: "VIEWER",
    active: true,
    expires_at: "2026-12-16T00:00:00.000Z",
  }, now)
  assert.equal(expired.user, null)
  assert.equal(expired.dropSession, true)

  const revoked = sessionUserFromJoinedRow({
    id: "usr_1",
    role: "SURVEYOR",
    active: true,
    expires_at: "2026-12-18T00:00:00.000Z",
    revoked_at: "2026-12-16T12:00:00.000Z",
  }, now)
  assert.equal(revoked.user, null)
  assert.equal(revoked.dropSession, false)

  const inactive = sessionUserFromJoinedRow({
    id: "usr_1",
    role: "VIEWER",
    active: false,
    expires_at: "2026-12-18T00:00:00.000Z",
  }, now)
  assert.equal(inactive.user, null)
  assert.equal(inactive.dropSession, false)
})
