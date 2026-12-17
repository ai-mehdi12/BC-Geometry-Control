import assert from "node:assert/strict"
import test from "node:test"
import { applyBcBridgeCommand, downstreamScopesFromRecord, downstreamWriteBlock } from "../src/lib/bc-bridge-approval"
import {
  BCM_HIDDEN_DENIED,
  BCM_VISIBILITY_ROLE_DENIED,
  applyBcmVisibilityCommand,
  isBcmHidden,
  withStoredBcmVisibility,
} from "../src/lib/bcm-visibility"

const now = "2026-12-17T02:30:00.000Z"

function project(extra: Record<string, unknown> = {}) {
  return {
    projectId: "prj_vi06",
    info: { projectName: "VI06", packageName: "BC08" },
    bcBridgeApprovals: [],
    bcmVisibility: [],
    castingApproval: { byScope: {} },
    surveys: { group: 0, byGroup: {} },
    controlLine: { group: 0, byGroup: { "P2::P5": { nodes: [{ id: "n", camber: 1 }] } } },
    ...extra,
  }
}

const casting = {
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
}

function hide(record: ReturnType<typeof project>, bcmKey = "P2::P5") {
  const result = applyBcmVisibilityCommand({
    action: "hide",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record,
    bcmKey,
    bcmLabel: "P2 to P5",
    now,
    id: `bcmv_${bcmKey}`,
  })
  assert.equal(result.ok, true)
  if (!result.ok) throw new Error(result.message)
  return { ...record, bcmVisibility: result.visibility }
}

test("a supervisor can hide a BCM that already has casting records", () => {
  const stored = project({ castingApproval: casting })
  const hidden = hide(stored)
  assert.equal(isBcmHidden(hidden.bcmVisibility, "prj_vi06", "BC08", "P2::P5"), true)
  assert.deepEqual(downstreamScopesFromRecord(hidden), [])
  assert.deepEqual(hidden.castingApproval, stored.castingApproval)
  assert.deepEqual(hidden.controlLine, stored.controlLine)
})

test("restore brings a legacy BCM back and leaves an unused BCM hidden from downstream", () => {
  const hidden = hide(project({ castingApproval: casting }))
  const restored = applyBcmVisibilityCommand({
    action: "restore",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: hidden,
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now: "2026-12-17T03:00:00.000Z",
  })
  assert.equal(restored.ok, true)
  if (!restored.ok) throw new Error(restored.message)
  const visible = { ...hidden, bcmVisibility: restored.visibility }
  assert.equal(isBcmHidden(visible.bcmVisibility, "prj_vi06", "BC08", "P2::P5"), false)
  assert.deepEqual(downstreamScopesFromRecord(visible).map((scope) => scope.bcmKey), ["P2::P5"])
  assert.equal(downstreamScopesFromRecord(visible)[0]?.source, "legacy")

  const unused = hide(project(), "P6::P9")
  const unusedRestored = applyBcmVisibilityCommand({
    action: "restore",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: unused,
    bcmKey: "P6::P9",
    bcmLabel: "P6 to P9",
    now,
  })
  assert.equal(unusedRestored.ok, true)
  if (!unusedRestored.ok) throw new Error(unusedRestored.message)
  assert.deepEqual(downstreamScopesFromRecord({ ...unused, bcmVisibility: unusedRestored.visibility }), [])
})

test("an approved BCM returns downstream only after it is restored", () => {
  const approved = applyBcBridgeCommand({
    action: "approve",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: project(),
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now,
    id: "bcb_1",
    ready: { ok: true },
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) throw new Error(approved.message)
  const hidden = hide(approved.record as ReturnType<typeof project>)
  assert.deepEqual(downstreamScopesFromRecord(hidden), [])
  const restored = applyBcmVisibilityCommand({
    action: "restore",
    role: "SUPERVISOR",
    actorId: "user_1",
    actorName: "Supervisor",
    record: hidden,
    bcmKey: "P2::P5",
    bcmLabel: "P2 to P5",
    now,
  })
  assert.equal(restored.ok, true)
  if (!restored.ok) throw new Error(restored.message)
  const scopes = downstreamScopesFromRecord({ ...hidden, bcmVisibility: restored.visibility })
  assert.equal(scopes[0]?.source, "approved")
})

test("surveyor and viewer cannot hide or restore", () => {
  for (const role of ["SURVEYOR", "VIEWER"] as const) {
    const result = applyBcmVisibilityCommand({
      action: "hide",
      role,
      actorId: "user_2",
      actorName: role,
      record: project(),
      bcmKey: "P2::P5",
      bcmLabel: "P2 to P5",
      now,
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.message, BCM_VISIBILITY_ROLE_DENIED)
  }
})

test("a hidden BCM rejects new casting and survey changes and a normal save cannot unhide it", () => {
  const hidden = hide(project({ castingApproval: casting }))
  const next = {
    ...hidden,
    surveys: {
      group: 0,
      byGroup: {
        "P2::P5": {
          selectedId: "n1",
          nodes: { n1: { nodeId: "n1", draft: null, approved: { submittedAt: now, stageName: "Stage 1" }, history: [] } },
        },
      },
    },
  }
  assert.equal(downstreamWriteBlock(hidden, next), BCM_HIDDEN_DENIED)
  const kept = withStoredBcmVisibility(hidden, { ...hidden, bcmVisibility: [] })
  assert.equal(isBcmHidden(kept.bcmVisibility, "prj_vi06", "BC08", "P2::P5"), true)
})
