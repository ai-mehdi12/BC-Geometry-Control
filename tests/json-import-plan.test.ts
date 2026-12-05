import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { buildJsonImportPlan } from "../src/lib/db/json-import-plan"

test("buildJsonImportPlan inventories users and projects", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-geometry-import-"))
  const usersPath = path.join(dir, "users.json")
  const sharedProjectPath = path.join(dir, "shared-project.json")
  fs.writeFileSync(usersPath, JSON.stringify({ users: [{ id: "usr_x" }] }))
  fs.writeFileSync(
    sharedProjectPath,
    JSON.stringify({
      registry: [{ id: "prj_a", name: "A", packageName: "P", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }],
      projects: {
        prj_a: {
          projectId: "prj_a",
          info: { projectName: "A", packageName: "P" },
          horizontal: [],
          vertical: [],
          span: { piers: [] },
          segment: { byGroup: {} },
        },
      },
    }),
  )

  const plan = buildJsonImportPlan({ sharedProjectPath, usersPath })
  assert.equal(plan.counts.projects, 1)
  assert.equal(plan.counts.users, 1)
  assert.equal(plan.projectChecksums.length, 1)
  assert.equal(plan.projectChecksums[0]?.projectId, "prj_a")
  assert.match(plan.checksums.usersSha256, /^[a-f0-9]{64}$/)
})