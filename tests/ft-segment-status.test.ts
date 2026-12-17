import assert from "node:assert/strict"
import test from "node:test"
import { approveCastingRecord, cancelCastingApproval } from "../src/lib/casting-approval"
import { controlLayoutForGroup } from "../src/lib/control-layout"
import { approveFormTraveller, defaultFormTraveller, type FtTriple } from "../src/lib/form-traveller"
import {
  FT_SEQUENCE_CAST_LOCKED,
  FT_SEQUENCE_NOT_ELIGIBLE,
  constructionPredecessors,
  ftSegmentStatusList,
  ftSequenceWriteBlock,
} from "../src/lib/ft-segment-status"
import { freshState, type AppState } from "../src/lib/model"
import { defaultSurveyState } from "../src/lib/survey-submission"

const ids = ["z-far", "a-near", "pier", "b-near", "m-far"]
const references = {
  first: ["pier"],
  assign: {
    "z-far": "pier",
    "a-near": "pier",
    "m-far": "pier",
    "b-near": "pier",
  },
}

function statuses(approved: string[], surveyed: string[]) {
  return ftSegmentStatusList({
    ids,
    references,
    castingApprovedIds: new Set(approved),
    surveyedIds: new Set(surveyed),
  })
}

function statusOf(rows: ReturnType<typeof statuses>, id: string) {
  return rows.find((row) => row.id === id)?.status
}

test("each reference side follows saved order, not the label", () => {
  const predecessors = constructionPredecessors(ids, references)
  assert.equal(predecessors.get("pier"), null)
  assert.equal(predecessors.get("a-near"), "pier")
  assert.equal(predecessors.get("z-far"), "a-near")
  assert.equal(predecessors.get("b-near"), "pier")
  assert.equal(predecessors.get("m-far"), "b-near")
})

test("the initial joint is Waiting and approval does not unlock the next segment", () => {
  assert.equal(statusOf(statuses([], []), "pier"), "Waiting")
  assert.equal(statusOf(statuses([], []), "a-near"), "Not Cast")
  assert.equal(statusOf(statuses([], []), "b-near"), "Not Cast")
  const ready = statuses(["pier"], [])
  assert.equal(statusOf(ready, "pier"), "Ready")
  assert.equal(statusOf(ready, "a-near"), "Not Cast")
  assert.equal(statusOf(ready, "b-near"), "Not Cast")
})

test("a submitted survey advances only the next joint on that side", () => {
  const cast = statuses(["pier"], ["pier"])
  assert.equal(statusOf(cast, "pier"), "Cast")
  assert.equal(statusOf(cast, "a-near"), "Waiting")
  assert.equal(statusOf(cast, "z-far"), "Not Cast")
  assert.equal(statusOf(cast, "b-near"), "Waiting")
  assert.equal(statusOf(cast, "m-far"), "Not Cast")

  const oneSide = statuses(["pier", "a-near"], ["pier", "a-near"])
  assert.equal(statusOf(oneSide, "a-near"), "Cast")
  assert.equal(statusOf(oneSide, "z-far"), "Waiting")
  assert.equal(statusOf(oneSide, "b-near"), "Waiting")
  assert.equal(statusOf(oneSide, "m-far"), "Not Cast")
})

test("an unsaved survey does not count, and cancelling a survey restores the sequence", () => {
  const draftOnly = statuses(["pier"], [])
  assert.equal(statusOf(draftOnly, "a-near"), "Not Cast")

  const restored = statuses(["pier", "a-near"], ["pier"])
  assert.equal(statusOf(restored, "pier"), "Cast")
  assert.equal(statusOf(restored, "a-near"), "Ready")
  assert.equal(statusOf(restored, "z-far"), "Not Cast")

  const cancelled = statuses(["pier"], [])
  assert.equal(statusOf(cancelled, "pier"), "Ready")
  assert.equal(statusOf(cancelled, "a-near"), "Not Cast")
  assert.equal(statusOf(cancelled, "b-near"), "Not Cast")
})

test("an existing approved or Cast successor stays in place when the preceding survey is cancelled", () => {
  const kept = statuses(["pier", "a-near", "z-far"], ["z-far"])
  assert.equal(statusOf(kept, "pier"), "Ready")
  assert.equal(statusOf(kept, "a-near"), "Ready")
  assert.equal(statusOf(kept, "z-far"), "Cast")
  assert.equal(statusOf(kept, "b-near"), "Not Cast")
})

const filled: FtTriple = { west: 1, center: 1, east: 1 }

function withReferences(state: AppState, first: string, assigned: string) {
  const layout = controlLayoutForGroup(state, 0)
  const next = {
    ...state,
    segment: {
      ...state.segment,
      byGroup: {
        ...state.segment.byGroup,
        [layout.key]: {
          edited: false,
          selected: 0,
          segments: [],
          endGap: null,
          finalLabel: "",
          references: { first: [first], assign: { [assigned]: first } },
        },
      },
    },
  }
  return { state: next, layout: controlLayoutForGroup(next, 0) }
}

function submittedSurvey(bcmKey: string, nodeId: string) {
  const surveys = defaultSurveyState()
  surveys.byGroup[bcmKey] = {
    selectedId: nodeId,
    nodes: {
      [nodeId]: {
        nodeId,
        draft: null,
        approved: {
          stageId: "s",
          west: { x: 1, y: 1, z: 1 },
          center: { x: 1, y: 1, z: 1 },
          east: { x: 1, y: 1, z: 1 },
          temperatureC: 20,
          surveyedOn: "2026-12-17",
          checkedBy: "",
          approvedBy: "",
          reviewedBy: "",
          id: "survey-1",
          projectId: "prj_seq",
          packageName: "PKG",
          bcmKey,
          nodeId,
          nodeLabel: nodeId,
          stageName: "Stage",
          castingApprovalId: "",
          controlLineMm: 0,
          baseElevation: 1,
          targetZ: filled,
          targetY: filled,
          submittedAt: "2026-12-17T02:00:00.000Z",
        },
        history: [],
      },
    },
  }
  return surveys
}

test("the server blocks an ineligible F/T change and keeps a survey-only save", () => {
  const base = freshState()
  base.projectId = "prj_seq"
  base.info.packageName = "PKG"
  const opened = controlLayoutForGroup(base, 0)
  const root = opened.ids[0]
  const follower = opened.ids[1]
  assert.ok(root && follower)
  const prepared = withReferences(base, root, follower)
  const applied = approveFormTraveller({
    state: defaultFormTraveller(),
    projectId: prepared.state.projectId,
    packageName: "PKG",
    bcmKey: prepared.layout.key,
    nextNodeId: follower,
    nextLabel: "next",
    existingNodeId: root,
    surveyRecordId: "survey-1",
    stageName: "Stage",
    surveyedOn: "2026-12-17",
    settingOutZ: filled,
    settingOutY: filled,
    siteZ: filled,
    siteY: filled,
    wetConcreteZ: filled,
  })
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  assert.match(ftSequenceWriteBlock(prepared.state, { ...prepared.state, formTraveller: applied.state }), new RegExp(FT_SEQUENCE_NOT_ELIGIBLE))
  const surveys = submittedSurvey(prepared.layout.key, root)
  assert.equal(ftSequenceWriteBlock(prepared.state, { ...prepared.state, surveys }), "")
})

test("cancelling the casting approval of a Cast segment is rejected and a Waiting segment can be approved", () => {
  const base = freshState()
  base.projectId = "prj_seq"
  base.info.packageName = "PKG"
  const opened = controlLayoutForGroup(base, 0)
  const root = opened.ids[0]
  const follower = opened.ids[1]
  assert.ok(root && follower)
  const prepared = withReferences(base, root, follower)
  const setting = approveFormTraveller({
    state: defaultFormTraveller(),
    projectId: prepared.state.projectId,
    packageName: "PKG",
    bcmKey: prepared.layout.key,
    nextNodeId: root,
    nextLabel: "pier",
    existingNodeId: "",
    surveyRecordId: "",
    stageName: "",
    surveyedOn: "",
    selfReferenced: true,
    settingOutZ: filled,
    settingOutY: filled,
    siteZ: filled,
    siteY: filled,
    wetConcreteZ: filled,
  })
  assert.equal(setting.ok, true)
  if (!setting.ok) return
  const record = setting.state.byGroup[prepared.layout.key].nodes[root].approved
  assert.ok(record)
  const approved = approveCastingRecord({
    state: prepared.state.castingApproval,
    record: record!,
    history: { targetZ: filled, targetY: filled, surveyZ: filled, surveyY: filled, errorZ: filled, errorY: filled },
    bcmLabel: "P1 to P2",
    existingLabel: "",
    nextLabel: "pier",
    actor: { userId: "user_1" },
    role: "SUPERVISOR",
    selfReferenced: true,
    approvedAt: "2026-12-17T01:00:00.000Z",
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) return
  const stored = {
    ...prepared.state,
    formTraveller: setting.state,
    castingApproval: approved.state,
    surveys: submittedSurvey(prepared.layout.key, root),
  }
  const cancelled = cancelCastingApproval({
    state: stored.castingApproval,
    projectId: stored.projectId,
    packageName: "PKG",
    bcmKey: prepared.layout.key,
    nextNodeId: root,
    reason: "check",
    actor: { userId: "user_1" },
    role: "SUPERVISOR",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  assert.match(ftSequenceWriteBlock(stored, { ...stored, castingApproval: cancelled.state }), new RegExp(FT_SEQUENCE_CAST_LOCKED))
  const nextSetting = approveFormTraveller({
    state: stored.formTraveller,
    projectId: stored.projectId,
    packageName: "PKG",
    bcmKey: prepared.layout.key,
    nextNodeId: follower,
    nextLabel: "next",
    existingNodeId: root,
    surveyRecordId: "survey-1",
    stageName: "Stage",
    surveyedOn: "2026-12-17",
    settingOutZ: filled,
    settingOutY: filled,
    siteZ: filled,
    siteY: filled,
    wetConcreteZ: filled,
  })
  assert.equal(nextSetting.ok, true)
  if (!nextSetting.ok) return
  assert.equal(ftSequenceWriteBlock(stored, { ...stored, formTraveller: nextSetting.state }), "")
})
