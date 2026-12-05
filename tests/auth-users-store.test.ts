import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import {
  createUser,
  ensureUserRegistry,
  findUserByUsername,
  listPublicUsers,
  resetUserPassword,
  updateUser,
  deactivateOrDeleteUser,
} from "../src/lib/auth/users-store"
import { verifyPassword } from "../src/lib/auth/password"

function tempUsersFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-geo-users-"))
  return path.join(dir, "users.json")
}

test("user registry bootstrap creates a supervisor", () => {
  const file = tempUsersFile()
  ensureUserRegistry(file)
  const users = listPublicUsers(file)
  assert.equal(users.length, 1)
  assert.equal(users[0]?.role, "SUPERVISOR")
})

test("last active supervisor cannot be demoted or deleted", () => {
  const file = tempUsersFile()
  ensureUserRegistry(file)
  const supervisor = listPublicUsers(file)[0]!
  const demote = updateUser(supervisor.id, { role: "VIEWER" }, file)
  assert.equal(demote.ok, false)
  const deactivate = deactivateOrDeleteUser(supervisor.id, "deactivate", file)
  assert.equal(deactivate.ok, false)
})

test("supervisor can create surveyor and reset password", () => {
  const file = tempUsersFile()
  ensureUserRegistry(file)
  const created = createUser(
    {
      username: "surveyor1",
      fullName: "Site Surveyor",
      email: "s@envico.local",
      role: "SURVEYOR",
      active: true,
      password: "Password1!",
    },
    file,
  )
  assert.equal(created.ok, true)
  const reset = resetUserPassword(created.user.id, "Password2!", file)
  assert.equal(reset.ok, true)
  const row = findUserByUsername("surveyor1", file)
  assert.ok(row && verifyPassword("Password2!", row.passwordSalt, row.passwordHash))
})