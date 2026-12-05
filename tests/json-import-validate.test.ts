import assert from "node:assert/strict"
import test from "node:test"
import { validateImportBundle } from "../src/lib/db/json-import-validate"
import type { LoadedImportBundle } from "../src/lib/db/json-import-load"

function emptyBundle(): LoadedImportBundle {
  return {
    users: [
      {
        id: "usr_a",
        username: "supervisor",
        fullName: "Supervisor",
        email: "",
        role: "SUPERVISOR",
        active: true,
        lastLogin: null,
        loginCount: 0,
        createdAt: "2026-01-01T00:00:00.000Z",
        passwordSalt: "salt",
        passwordHash: "hash",
      },
    ],
    store: {
      active: "A",
      activeId: "prj_a",
      savedAt: "2026-01-01T00:00:00.000Z",
      registry: [
        {
          id: "prj_a",
          name: "A",
          packageName: "Pkg",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      projects: {
        prj_a: {
          projectId: "prj_a",
          info: { projectName: "A", packageName: "Pkg" },
          horizontal: [],
          vertical: [],
          span: { piers: [] },
          segment: { byGroup: {} },
        },
      },
      legacyByName: {},
    },
  }
}

test("validateImportBundle accepts a minimal bundle", () => {
  assert.equal(validateImportBundle(emptyBundle()).ok, true)
})

test("validateImportBundle rejects ambiguous survey records", () => {
  const bundle = emptyBundle()
  bundle.store.projects.prj_a!.surveys = {
    group: 0,
    byGroup: {
      "P1::P4": {
        selectedId: "",
        nodes: {
          "P1::P4#0": {
            nodeId: "P1::P4#0",
            draft: null,
            approved: {
              id: "sur_1",
              projectId: "prj_a",
              packageName: "Pkg",
              bcmKey: "P1::P4",
              nodeId: "P1::P4#0",
              nodeLabel: "1",
              stageId: "s1",
              stageName: "Stage",
              castingApprovalId: "",
              controlLineMm: null,
              baseElevation: null,
              targetZ: { west: null, center: null, east: null },
              targetY: { west: null, center: null, east: null },
              submittedAt: "2026-01-01T00:00:00.000Z",
              surveyedOn: "",
              checkedBy: "",
              approvedBy: "",
              reviewedBy: "",
              temperatureC: null,
              west: { x: null, y: null, z: null },
              center: { x: null, y: null, z: null },
              east: { x: null, y: null, z: null },
            },
            history: [
              {
                id: "sur_2",
                projectId: "prj_a",
                packageName: "Pkg",
                bcmKey: "P1::P4",
                nodeId: "P1::P4#0",
                nodeLabel: "1",
                stageId: "s2",
                stageName: "Stage",
                castingApprovalId: "",
                controlLineMm: null,
                baseElevation: null,
                targetZ: { west: null, center: null, east: null },
                targetY: { west: null, center: null, east: null },
                submittedAt: "2026-01-02T00:00:00.000Z",
                surveyedOn: "",
                checkedBy: "",
                approvedBy: "",
                reviewedBy: "",
                temperatureC: null,
                west: { x: null, y: null, z: null },
                center: { x: null, y: null, z: null },
                east: { x: null, y: null, z: null },
              },
            ],
          },
        },
      },
    },
  }
  const result = validateImportBundle(bundle)
  assert.equal(result.ok, false)
  if (!result.ok) assert.ok(result.issues.some((issue) => issue.code === "SURVEY_ACTIVE_WITH_HISTORY"))
})