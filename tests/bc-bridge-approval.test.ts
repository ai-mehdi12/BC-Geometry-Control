import assert from "node:assert/strict"
import test from "node:test"
import {
  BC_BRIDGE_DOWNSTREAM_DENIED,
  BC_BRIDGE_REVOKE_BLOCKED,
  BC_BRIDGE_ROLE_DENIED,
  CONTROL_LINE_REQUIRED,
  SAVE_BEFORE_BC_BRIDGE,
  activeBcBridgeApproval,
  applyBcBridgeCommand,
  controlLineReadyForApproval,
  downstreamScopesFromRecord,
  downstreamWriteBlock,
  withStoredBcBridgeApprovals,
} from "../src/lib/bc-bridge-approval"

const now = "2026-12-17T02:00:00.000Z"
const ready = { ok: true as const }

function project(extra: Record<string, unknown> = {}) {
  return {
    projectId: "prj_vi06",
    info: { projectName: "VI06", packageName: "BC08" },
    bcBridgeApprovals: [],
    castingApproval: { byScope: {} },
    surveys: { group: 0, byGroup: {} },
    ...extra,
  }
}

function approve(record: ReturnType<typeof project>, bcmKey: string, label = bcmKey) {
  const result = applyBcBridgeCommand({
    action: "approve",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record,
    bcmKey,
    bcmLabel: label,
    now,
    id: `bcb_${bcmKey}`,
    ready,
  })
  assert.equal(result.ok, true)
  if (!result.ok) throw new Error(result.message)
  return result.record
}

test("a new BCM is not approved and stays out of downstream scopes", () => {
  const record = project()
  assert.equal(activeBcBridgeApproval(record.bcBridgeApprovals, "prj_vi06", "BC08", "P2::P5"), undefined)
  assert.deepEqual(downstreamScopesFromRecord(record), [])
})

test("approval is stored for one pier pair and leaves the other hidden", () => {
  const record = approve(project(), "P2::P5", "P2 to P5")
  const scopes = downstreamScopesFromRecord(record)
  assert.deepEqual(scopes.map((scope) => scope.bcmKey), ["P2::P5"])
  assert.equal(scopes[0]?.source, "approved")
  assert.equal(activeBcBridgeApproval(record.bcBridgeApprovals, "prj_vi06", "BC08", "P6::P9"), undefined)
  const approval = activeBcBridgeApproval(record.bcBridgeApprovals, "prj_vi06", "BC08", "P2::P5")
  assert.equal(approval?.approvedByName, "Supervisor")
  assert.equal(approval?.approvedAt, now)
})

test("an unrelated package is not visible unless it has an approved BCM", () => {
  const first = approve(project(), "P2::P5")
  const other = project({ projectId: "prj_other", info: { projectName: "VI06", packageName: "BC09" } })
  const scopes = [...downstreamScopesFromRecord(first), ...downstreamScopesFromRecord(other)]
  assert.deepEqual(
    scopes.map((scope) => scope.packageName),
    ["BC08"],
  )
})

test("unsaved or incomplete control line data is not approved", () => {
  assert.equal(controlLineReadyForApproval({ nodeIds: ["a"], savedGroup: { nodes: [{ id: "a", camber: 1 }] }, draftMatchesSaved: false, preparationSaved: true }).ok, false)
  assert.equal(
    controlLineReadyForApproval({ nodeIds: ["a"], savedGroup: { nodes: [{ id: "a", camber: 1 }] }, draftMatchesSaved: false, preparationSaved: false }).message,
    SAVE_BEFORE_BC_BRIDGE,
  )
  assert.equal(
    controlLineReadyForApproval({ nodeIds: ["a"], savedGroup: undefined, draftMatchesSaved: true, preparationSaved: true }).message,
    CONTROL_LINE_REQUIRED,
  )
  const record = project()
  const denied = applyBcBridgeCommand({
    action: "approve",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record,
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now,
    ready: { ok: false, message: SAVE_BEFORE_BC_BRIDGE },
  })
  assert.equal(denied.ok, false)
  if (!denied.ok) assert.equal(denied.message, SAVE_BEFORE_BC_BRIDGE)
})

test("surveyor and viewer cannot approve or cancel", () => {
  for (const role of ["SURVEYOR", "VIEWER"] as const) {
    const result = applyBcBridgeCommand({
      action: "approve",
      role,
      actorId: "user_2",
      actorName: role,
      record: project(),
      bcmKey: "P2::P5",
      bcmLabel: "P2 to P5",
      now,
      ready,
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.message, BC_BRIDGE_ROLE_DENIED)
  }
})

test("cancel removes the downstream BCM when no casting or survey record exists", () => {
  const approved = approve(project(), "P2::P5", "P2 to P5")
  const revoked = applyBcBridgeCommand({
    action: "revoke",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: approved,
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now: "2026-12-17T03:00:00.000Z",
    ready,
  })
  assert.equal(revoked.ok, true)
  if (!revoked.ok) throw new Error(revoked.message)
  assert.deepEqual(downstreamScopesFromRecord(revoked.record), [])
  assert.equal(activeBcBridgeApproval(revoked.record.bcBridgeApprovals, "prj_vi06", "BC08", "P2::P5"), undefined)
})

test("cancel is blocked when casting or survey records already exist", () => {
  const approved = approve(project(), "P2::P5")
  const withCasting = {
    ...approved,
    castingApproval: {
      byScope: {
        scope: [{
          id: "cast_1",
          projectId: "prj_vi06",
          packageName: "BC08",
          bcmKey: "P2::P5",
          nextNodeId: "P2::P5#1",
          status: "approved",
          revision: 0,
          approvedAt: now,
        }],
      },
    },
  }
  const blocked = applyBcBridgeCommand({
    action: "revoke",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: withCasting,
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now,
    ready,
  })
  assert.equal(blocked.ok, false)
  if (!blocked.ok) assert.equal(blocked.message, BC_BRIDGE_REVOKE_BLOCKED)
  const withSurvey = project({
    bcBridgeApprovals: approved.bcBridgeApprovals,
    surveys: {
      group: 0,
      byGroup: {
        "P2::P5": {
          selectedId: "n1",
          nodes: { n1: { nodeId: "n1", draft: null, approved: { submittedAt: now, stageName: "Stage 1" }, history: [] } },
        },
      },
    },
  })
  const surveyBlock = applyBcBridgeCommand({
    action: "revoke",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: withSurvey,
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now,
    ready,
  })
  assert.equal(surveyBlock.ok, false)
})

test("existing casting and survey records stay visible without a new approval", () => {
  const record = project({
    castingApproval: {
      byScope: {
        scope: [{
          id: "cast_old",
          projectId: "prj_vi06",
          packageName: "BC08",
          bcmKey: "P2::P5",
          nextNodeId: "P2::P5#1",
          status: "cancelled",
          revision: 1,
          approvedAt: now,
        }],
      },
    },
  })
  const scopes = downstreamScopesFromRecord(record)
  assert.equal(scopes.length, 1)
  assert.equal(scopes[0]?.source, "legacy")
  assert.equal(scopes[0]?.bcmKey, "P2::P5")
  assert.equal(downstreamWriteBlock(record, record), null)
})

test("a new casting or survey change is rejected until the BCM is approved", () => {
  const previous = project()
  const next = project({
    surveys: {
      group: 0,
      byGroup: {
        "P6::P9": {
          selectedId: "n1",
          nodes: { n1: { nodeId: "n1", draft: null, approved: { submittedAt: now, stageName: "Stage 1" }, history: [] } },
        },
      },
    },
  })
  assert.equal(downstreamWriteBlock(previous, next), BC_BRIDGE_DOWNSTREAM_DENIED)
  const approved = approve(previous, "P6::P9")
  assert.equal(downstreamWriteBlock(approved, { ...next, bcBridgeApprovals: approved.bcBridgeApprovals }), null)
})

test("a normal save cannot replace stored BC Bridge approval", () => {
  const previous = approve(project(), "P2::P5")
  const kept = withStoredBcBridgeApprovals(previous, project({ bcBridgeApprovals: [] }))
  assert.equal(activeBcBridgeApproval(kept.bcBridgeApprovals, "prj_vi06", "BC08", "P2::P5")?.status, "approved")
})
