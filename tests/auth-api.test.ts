import assert from "node:assert/strict"
import test from "node:test"
import { authorizeExportForRole, authorizeProjectMutation } from "../src/lib/auth/project-mutation"
import type { SessionUser } from "../src/lib/auth/types"

const supervisor: SessionUser = {
  id: "u1",
  username: "supervisor",
  fullName: "Supervisor",
  email: "s@local",
  role: "SUPERVISOR",
}

const surveyor: SessionUser = { ...supervisor, id: "u2", username: "surveyor", role: "SURVEYOR" }
const viewer: SessionUser = { ...supervisor, id: "u3", username: "viewer", role: "VIEWER" }

test("unauthenticated project mutation is rejected", () => {
  const result = authorizeProjectMutation(null, { next: { projectId: "p1" } })
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.status, 401)
})

test("viewer cannot authorize engineering exports or project saves", () => {
  assert.equal(authorizeExportForRole("VIEWER", "setting-out-report").ok, false)
  const save = authorizeProjectMutation(viewer, { next: { projectId: "p1", surveys: {} } })
  assert.equal(save.ok, false)
  if (!save.ok) assert.equal(save.status, 403)
})

test("surveyor cannot save non-survey project fields", () => {
  const previous = { projectId: "p1", segment: { group: 0 }, surveys: {} }
  const tampered = { projectId: "p1", segment: { group: 1 }, surveys: {} }
  const blocked = authorizeProjectMutation(surveyor, { previous, next: tampered })
  assert.equal(blocked.ok, false)
  const allowed = authorizeProjectMutation(surveyor, {
    previous,
    next: { ...previous, surveys: { byGroup: { k: { selectedId: "n", nodes: {} } } } },
  })
  assert.equal(allowed.ok, true)
})