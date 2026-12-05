import assert from "node:assert/strict"
import test from "node:test"
import { PASSWORD_POLICY_MESSAGE, validateNewPassword } from "../src/lib/auth/password-policy"
import { createUser, ensureUserRegistry, resetUserPassword } from "../src/lib/auth/users-store"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

test("validateNewPassword accepts any four characters with no complexity rules", () => {
  assert.equal(validateNewPassword("1234").ok, true)
  assert.equal(validateNewPassword("abcd").ok, true)
  assert.equal(validateNewPassword("!@#$").ok, true)
  assert.equal(validateNewPassword("a1!x").ok, true)
})

test("validateNewPassword rejects fewer than four characters", () => {
  const short = validateNewPassword("abc")
  assert.equal(short.ok, false)
  if (!short.ok) assert.equal(short.message, PASSWORD_POLICY_MESSAGE)
})

test("users-store enforces the same password policy on create and reset", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-geo-pw-"))
  const file = path.join(dir, "users.json")
  ensureUserRegistry(file)
  const tooShort = createUser(
    { username: "u1", fullName: "U1", email: "", role: "VIEWER", active: true, password: "123" },
    file,
  )
  assert.equal(tooShort.ok, false)
  if (!tooShort.ok) assert.equal(tooShort.message, PASSWORD_POLICY_MESSAGE)
  const created = createUser(
    { username: "u2", fullName: "U2", email: "", role: "VIEWER", active: true, password: "1234" },
    file,
  )
  assert.equal(created.ok, true)
  const badReset = resetUserPassword(created.user.id, "xy", file)
  assert.equal(badReset.ok, false)
  if (!badReset.ok) assert.equal(badReset.message, PASSWORD_POLICY_MESSAGE)
  assert.equal(resetUserPassword(created.user.id, "9999", file).ok, true)
})