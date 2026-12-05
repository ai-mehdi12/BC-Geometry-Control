import assert from "node:assert/strict"
import test from "node:test"
import { isSurveyOnlyProjectMutation } from "../src/lib/auth/project-save-guard"

test("survey-only mutation changes surveys field only", () => {
  const base = { projectId: "p1", info: { projectName: "A" }, segment: { group: 0 }, surveys: { byGroup: {} } }
  const next = { ...base, surveys: { byGroup: { k: { selectedId: "n", nodes: {} } } } }
  assert.equal(isSurveyOnlyProjectMutation(base, next), true)
  const tampered = { ...next, segment: { group: 1 } }
  assert.equal(isSurveyOnlyProjectMutation(base, tampered), false)
})

test("survey-only mutation tolerates neon rebuild vs client key order", () => {
  const dbShape = {
    projectId: "p1",
    info: { epoxy: 0, packageName: "PKG", projectName: "VI06" },
    span: { dist: 40, input: "span", piers: [{ km: 40, name: "P1", span: 60 }] },
    segment: { group: 0, byGroup: {} },
    surveys: { group: 0, byGroup: { k: { selectedId: "n", nodes: { n: { nodeId: "n", approved: { id: "s1" } } } } } },
  }
  const clientShape = {
    ...dbShape,
    info: { projectName: "VI06", packageName: "PKG", epoxy: 0 },
    span: { dist: 40, input: "span", piers: [{ name: "P1", span: 60, km: 40 }] },
    surveys: {
      group: 0,
      byGroup: { k: { selectedId: "n", nodes: { n: { nodeId: "n", approved: null, draft: { id: "s1" }, history: [] } } } },
    },
  }
  assert.equal(isSurveyOnlyProjectMutation(dbShape, clientShape), true)
})