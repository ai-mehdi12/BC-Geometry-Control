import assert from "node:assert/strict"
import test from "node:test"
import { authorizeProjectMutation } from "../src/lib/auth/project-mutation"
import { cancelNodeSurvey, normalizeSurveys } from "../src/lib/survey-submission"
import { defaultFormTraveller } from "../src/lib/form-traveller"
import { createNeonSql } from "../src/lib/db/neon-sql"
import { neonProjectStore } from "../src/lib/db/neon-project-store"
import { neonUserStore } from "../src/lib/db/neon-user-store"
import { createProjectId } from "../src/lib/storage/shared-file"

const runIsolated = process.env.BC_GEOMETRY_TEST_NEON === "1" && Boolean(process.env.DATABASE_URL?.trim())

test(
  "neon isolated project save and survey cancel keeps F/T approved records",
  { skip: !runIsolated },
  async () => {
    const projectId = createProjectId()
    const created = await neonProjectStore.createEmptyProject("Neon Iso", `PKG_${projectId.slice(-6)}`, projectId)
    assert.equal(created.ok, true)
  if (!created.ok) return

    const ftId = `ft_${projectId}`
    const surveyId = `sur_${projectId}`
    const bcmKey = "P1::P4"
    const nodeId = `${bcmKey}#0`

    const record = {
      ...created.record,
      surveys: normalizeSurveys({
        group: 0,
        byGroup: {
          [bcmKey]: {
            selectedId: nodeId,
            nodes: {
              [nodeId]: {
                nodeId,
                draft: null,
                approved: {
                  id: surveyId,
                  projectId,
                  packageName: created.record.info?.packageName,
                  bcmKey,
                  nodeId,
                  nodeLabel: "1",
                  stageId: "st1",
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
                history: [],
              },
            },
          },
        },
      }),
      formTraveller: defaultFormTraveller(),
    }
    record.formTraveller!.byGroup[bcmKey] = {
      selectedNextId: nodeId,
      nodes: {
        [nodeId]: {
          draft: null,
          approved: {
            id: ftId,
            projectId,
            packageName: String(created.record.info?.packageName || ""),
            bcmKey,
            existingNodeId: nodeId,
            nextNodeId: `${bcmKey}#1`,
            surveyRecordId: surveyId,
            stageName: "Stage",
            surveyStageId: "st1",
            surveyStageName: "Stage",
            surveyedOn: "",
            settingOutZ: { west: 1, center: 2, east: 3 },
            settingOutY: { west: null, center: null, east: null },
            siteZ: { west: null, center: null, east: null },
            siteY: { west: null, center: null, east: null },
            wetConcreteZ: { west: null, center: null, east: null },
            targetZ: { west: 1, center: 2, east: 3 },
            targetY: { west: null, center: null, east: null },
            approvedAt: "2026-01-01T00:00:00.000Z",
          },
        },
      },
    }

    const saved = await neonProjectStore.saveProjectById(record)
    assert.equal(saved.ok, true)

    const cancelled = cancelNodeSurvey({
      surveys: record.surveys,
      bcmKey,
      nodeId,
      nodeLabel: "1",
      projectId,
      packageName: String(created.record.info?.packageName || ""),
      role: "SUPERVISOR",
    })
    assert.equal(cancelled.ok, true)
    if (!cancelled.ok) return

    const afterRecord = { ...record, surveys: cancelled.surveys }
    const savedAfter = await neonProjectStore.saveProjectById(afterRecord)
    assert.equal(savedAfter.ok, true)

    const sql = createNeonSql()!
    const ftRows = await sql`SELECT COUNT(*)::int AS count FROM form_traveller_records WHERE project_id = ${projectId}`
    assert.equal(Number((ftRows[0] as { count?: number }).count), 1)

    const reopened = await neonProjectStore.readProjectRecord(projectId)
    const ftNode = reopened?.record.formTraveller as typeof record.formTraveller
    assert.equal(ftNode?.byGroup[bcmKey]?.nodes[nodeId]?.approved?.id, ftId)

    await neonProjectStore.deleteProjectById?.(projectId)
  },
)

test(
  "neon isolated user role update is transactional and viewer cannot mutate projects",
  { skip: !runIsolated },
  async () => {
    const userId = `usr_neon_iso_${Date.now().toString(36)}`
    const created = await neonUserStore.createUser({
      username: userId,
      fullName: "Neon Iso",
      email: "",
      role: "VIEWER",
      active: true,
      password: "testpass",
    })
    assert.equal(created.ok, true)

    const updated = await neonUserStore.updateUser(created.user!.id, { role: "SURVEYOR" })
    assert.equal(updated.ok, true)
    if (updated.ok) assert.equal(updated.user.role, "SURVEYOR")

    const denied = authorizeProjectMutation(
      { id: created.user!.id, username: userId, fullName: "Neon Iso", email: "", role: "VIEWER" },
      { previous: { info: {} }, next: { info: { projectName: "X" } } },
    )
    assert.equal(denied.ok, false)

    await neonUserStore.deleteUserById?.(created.user!.id)
  },
)