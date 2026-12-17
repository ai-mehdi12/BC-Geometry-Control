import assert from "node:assert/strict"
import test from "node:test"
import { buildErectionSheet, type ErectionSurveyRecord } from "../src/lib/erection-sheet"
import {
  approveFormTraveller,
  cantileverPredecessor,
  defaultFormTraveller,
  formTravellerChanged,
  ftRecordNeedsReview,
  isSelfReferencedNode,
  ftDisplayTargetGlobalY,
  ftSettingOutGlobal,
  ftSettingTargetY,
  ftSettingTargetZ,
  ftSurveyChoiceLabel,
  normalizeFormTraveller,
} from "../src/lib/form-traveller"
import { CASTING_TAB_LABELS } from "../src/lib/navigation"
import { applyProject, applySaved, freshState } from "../src/lib/model"
import { buildSettingOutTable } from "../src/lib/setting-out"
import { chosenErectionRecords, surveyGlobalFromSnapshot } from "../src/lib/survey-submission"

test("the F/T subtab follows Erection Control and Survey History", () => {
  assert.deepEqual(CASTING_TAB_LABELS, ["Setting Out Coordinates", "Erection Control and Survey History", "F/T Setting Target"])
})

test("each cantilever arm keeps its own previous joint", () => {
  const nodes = [
    { id: "p2", label: "P2", station: 60 },
    { id: "m00", label: "P2-M00", station: 64 },
    { id: "m01", label: "P2-M01", station: 68 },
    { id: "m02", label: "P2-M02", station: 72 },
    { id: "close", label: "Closure", station: 110 },
    { id: "p3m01", label: "P3-M01", station: 152 },
    { id: "p3m00", label: "P3-M00", station: 156 },
    { id: "p3", label: "P3", station: 160 },
  ]
  const piers = [{ station: 0 }, { station: 60 }, { station: 160 }, { station: 220 }]
  assert.equal(cantileverPredecessor(nodes, piers, "m00").existingId, "p2")
  assert.equal(cantileverPredecessor(nodes, piers, "m01").existingId, "m00")
  assert.equal(cantileverPredecessor(nodes, piers, "m02").existingId, "m01")
  assert.equal(cantileverPredecessor(nodes, piers, "p3m00").existingId, "p3")
  assert.equal(cantileverPredecessor(nodes, piers, "p3m01").existingId, "p3m00")
  assert.equal(cantileverPredecessor(nodes, piers, "m01").existingId === "p3m01", false)
  const closure = cantileverPredecessor(nodes, piers, "close")
  assert.equal(closure.ambiguous, true)
  assert.equal(closure.existingId, null)
  assert.equal(cantileverPredecessor(nodes, piers, "p2").ambiguous, true)
  const reversed = [
    { id: "p3", label: "P3", station: 160 },
    { id: "p3m00", label: "P3-M00", station: 156 },
    { id: "p3m01", label: "P3-M01", station: 152 },
  ]
  assert.equal(cantileverPredecessor(reversed, [{ station: 220 }, { station: 160 }, { station: 60 }, { station: 0 }], "p3m01").existingId, "p3m00")
})

test("the selected submitted record supplies the history rows", () => {
  const older: ErectionSurveyRecord = {
    recordId: "n::1::2026-11-18T07:08:16.000Z",
    nodeId: "n",
    stageId: "1",
    stageName: "CS101_PierTable_Complete",
    controlLineMm: 3,
    baseElevation: 25,
    center: { verticalZ: 25.003, lateralY: 0 },
    east: { verticalZ: 25.004, lateralY: 4.25 },
    west: { verticalZ: 25.001, lateralY: -4.25 },
    temperatureC: 20,
    surveyedOn: "2026-11-18",
    targetZ: { center: 25.003, east: 25.003, west: 25.003 },
    targetY: { center: 0, east: 4.25, west: -4.25 },
    targetGlobalX: { west: -1, center: 0, east: 1 },
    targetGlobalY: { west: -4, center: 0, east: 4 },
    surveyX: { west: -1, center: 0, east: 1 },
    surveyY: { west: -4, center: 0, east: 4 },
    surveyZ: { west: 25.001, center: 25.003, east: 25.004 },
  }
  const newer: ErectionSurveyRecord = {
    ...older,
    recordId: "n::1::2026-11-18T07:11:45.000Z",
    center: { verticalZ: null, lateralY: null },
    east: { verticalZ: null, lateralY: null },
    west: { verticalZ: null, lateralY: null },
  }
  const setting = {
    nodes: [{
      id: "n",
      label: "P2",
      localReady: true,
      note: "",
      global: {
        center: { x: 0, y: 0, z: 90 },
        east: { x: 1, y: 4, z: 90 },
        west: { x: -1, y: -4, z: 90 },
      },
      local: {
        center: { x: 0, y: 0, z: 90 },
        east: { x: 0, y: 4.25, z: 90 },
        west: { x: 0, y: -4.25, z: 90 },
      },
    }],
    notes: [],
    localBlocked: false,
  }
  const selected = chosenErectionRecords([older, newer], { n: older.recordId || "" })
  const sheet = buildErectionSheet({ ids: ["n"], labels: ["P2"], stationX: [60], settingOut: setting, surveys: selected })
  const node = sheet.nodes[0]
  assert.equal(node.stageName, "CS101_PierTable_Complete")
  assert.equal(node.surveyedOn, "2026-11-18")
  assert.deepEqual(node.targetZ, older.targetZ)
  assert.deepEqual(node.targetY, older.targetGlobalY)
  assert.equal(node.surveyZ.center, 25.003)
  assert.equal(node.errorZ.center, 0)
  assert.equal(node.targetZ.center === 90 + 3 / 1000, false)
  const labels = ftSurveyChoiceLabel(older, [older, newer])
  assert.match(labels, /CS101_PierTable_Complete — 2026-11-18 07:08:16/)
})

test("F/T tables read Setting Out global X/Y and site adjustment does not move them", () => {
  const node = {
    id: "n",
    label: "M01",
    localReady: true,
    note: "",
    global: {
      center: { x: 100, y: 200, z: 25.227 },
      east: { x: 102.5, y: 200, z: 25.227 },
      west: { x: 97.5, y: 200, z: 25.227 },
    },
    local: {
      center: { x: 12.5, y: 0, z: 25.227 },
      east: { x: 12.5, y: 4.25, z: 25.227 },
      west: { x: 12.5, y: -4.25, z: 25.227 },
    },
  }
  const global = ftSettingOutGlobal(node)
  assert.equal(global.x.center, 100)
  assert.equal(global.y.east, 200)
  const targetY = ftDisplayTargetGlobalY(global.y)
  assert.equal(targetY.center, 200)
  assert.equal(targetY.east, 200)
  const survey = surveyGlobalFromSnapshot({
    id: "r",
    projectId: "",
    packageName: "",
    bcmKey: "",
    nodeId: "n",
    nodeLabel: "",
    stageName: "",
    castingApprovalId: "",
    stageId: "0",
    controlLineMm: 0,
    baseElevation: 25,
    targetZ: { center: 25, east: 25, west: 25 },
    targetY: { center: 0, east: 0, west: 0 },
    submittedAt: "",
    west: { x: 97.4, y: 199.9, z: 25.001 },
    center: { x: 100.01, y: 200, z: 25.003 },
    east: { x: 102.6, y: 200.1, z: 25.004 },
    temperatureC: null,
    surveyedOn: "",
    checkedBy: "",
    approvedBy: "",
    reviewedBy: "",
  })
  assert.equal(survey.x.center, 100.01)
  assert.equal(survey.z.west, 25.001)
})

test("setting-out Z is used once and the control line is not added", () => {
  const table = buildSettingOutTable({
    labels: ["M01"],
    joints: [{ station: 10, z: 25.223, center: { x: 0, y: 0 }, east: { x: 4, y: 0 }, west: { x: -4, y: 0 } }],
    ids: ["n"],
    references: { first: ["n"], assign: {} },
    geom: null,
    adjustmentMm: 0,
    approvedCambers: [4],
    methodLocalX: [12.5],
  })
  const settingZ = table.nodes[0].global.center.z
  assert.ok(settingZ != null && Math.abs(settingZ - (25.223 + 4 / 1000)) < 1e-12)
  const target = ftSettingTargetZ(settingZ, 5, 16)
  assert.ok(target != null && Math.abs(target - (settingZ + (5 + 16) / 1000)) < 1e-12)
  const doubled = ftSettingTargetZ(settingZ + 4 / 1000, 5, 16)
  assert.ok(doubled != null && Math.abs(doubled - target) > 1e-6)
  assert.equal(ftSettingTargetZ(settingZ, null, 16), null)
  assert.equal(ftSettingTargetZ(settingZ, 0, 0), 25.227)
  assert.equal(ftSettingTargetY(4.25, -3), 4.247)
  assert.equal(ftSettingTargetY(4.25, null), null)
  assert.equal(ftSettingTargetZ(25, 5, 16), ftSettingTargetZ(25, 16, 5))
  assert.notEqual(ftSettingTargetZ(25, 5, 0), ftSettingTargetZ(25, -5, 0))
  assert.notEqual(ftSettingTargetY(-4.25, 2), ftSettingTargetY(4.25, 2))
})

test("Apply stores only the F/T snapshot and leaves a saved target unchanged", () => {
  const surveys = { group: 0, byGroup: { "P2::P3": { selectedId: "n", nodes: {} } } }
  const before = JSON.stringify(surveys)
  const approved = approveFormTraveller({
    state: defaultFormTraveller(),
    projectId: "prj",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    nextLabel: "P2-M01",
    existingNodeId: "m00",
    surveyRecordId: "survey-1",
    stageName: "CS101_PierTable_Complete",
    surveyedOn: "2026-11-18",
    settingOutZ: { west: 25.227, center: 25.227, east: 25.227 },
    settingOutY: { west: -4.25, center: 0, east: 4.25 },
    siteZ: { west: 1, center: 5, east: null },
    siteY: { west: 0, center: -2, east: 3 },
    wetConcreteZ: { west: 16, center: 16, east: 16 },
    approvedAt: "2026-11-19T00:00:00.000Z",
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) return
  assert.equal(JSON.stringify(surveys), before)
  assert.equal(approved.record.surveyStageId, "")
  assert.equal(approved.record.targetZ.center, 25.248)
  assert.equal(approved.record.targetZ.east, null)
  assert.equal(approved.record.siteY.center, -2)
  assert.equal(approved.record.targetY.center, 0)
  assert.equal(approved.record.targetY.west, -4.25)
  const other = approveFormTraveller({
    ...{
      state: defaultFormTraveller(),
      projectId: "other",
      packageName: "Other",
      bcmKey: "A::B",
      nextNodeId: "m01",
      nextLabel: "P2-M01",
      existingNodeId: "m00",
      surveyRecordId: "survey-9",
      stageName: "Stage",
      surveyedOn: "2026-11-01",
      settingOutZ: { west: 1, center: 1, east: 1 },
      settingOutY: { west: 1, center: 1, east: 1 },
      siteZ: { west: 0, center: 0, east: 0 },
      siteY: { west: 0, center: 0, east: 0 },
      wetConcreteZ: { west: 0, center: 0, east: 0 },
      approvedAt: "2026-11-19T01:00:00.000Z",
    },
  })
  assert.equal(other.ok, true)
  if (!other.ok) return
  assert.notEqual(other.record.targetZ.center, approved.record.targetZ.center)
  const drifted = { ...approved.record, settingOutZ: { west: 25.227, center: 26, east: 25.227 } }
  assert.equal(ftRecordNeedsReview(approved.record, {
    existingNodeId: "m00",
    surveyRecordId: "survey-1",
    settingOutZ: approved.record.settingOutZ,
    settingOutY: approved.record.settingOutY,
  }), false)
  assert.equal(ftRecordNeedsReview(drifted, {
    existingNodeId: "m00",
    surveyRecordId: "survey-1",
    settingOutZ: { west: 25.227, center: 25.227, east: 25.227 },
    settingOutY: approved.record.settingOutY,
  }), true)
  assert.equal(drifted.targetZ.center, 25.248)
  const loaded = normalizeFormTraveller(JSON.parse(JSON.stringify(approved.state)))
  assert.equal(loaded.byGroup["P684::P687"].nodes.m01.approved?.targetZ.center, 25.248)
  assert.equal(formTravellerChanged(approved.state, loaded), false)
  const edited = {
    ...approved.state,
    byGroup: {
      "P684::P687": {
        selectedNextId: "m01",
        nodes: {
          m01: {
            draft: { ...approved.record, siteZ: { west: 1, center: 8, east: null } },
            approved: approved.record,
          },
        },
      },
    },
  }
  assert.equal(formTravellerChanged(edited, approved.state), true)
  const base = freshState()
  base.info = { ...base.info, projectName: "FT Isolation" }
  base.formTraveller = approved.state
  base.surveys = { group: 3, byGroup: {} }
  const applied = applyProject(base)
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  assert.equal(applied.state.formTraveller?.byGroup["P684::P687"].nodes.m01.approved?.targetZ.center, 25.248)
  assert.equal(applied.state.surveys?.group, 3)
  const roundTrip = applySaved(JSON.parse(JSON.stringify({ ...applied.state, horizontal: applied.state.horizontal, vertical: applied.state.vertical })), freshState())
  assert.equal(roundTrip?.formTraveller?.byGroup["P684::P687"].nodes.m01.approved?.targetZ.center, 25.248)
  assert.equal(roundTrip?.surveys?.group, 3)
})

test("a self-referenced node is saved without a previous joint or survey", () => {
  const references = { first: ["p2", "p3"], assign: { "p2-s00": "p2", "p3-s00": "p3" } }
  assert.equal(isSelfReferencedNode(references, "p2"), true)
  assert.equal(isSelfReferencedNode(references, "p3"), true)
  assert.equal(isSelfReferencedNode(references, "p2-s00"), false)
  assert.equal(isSelfReferencedNode({ first: [], assign: { pier: "pier" } }, "pier"), true)
  assert.equal(isSelfReferencedNode({ first: [], assign: {} }, "P2"), false)
  const kept = approveFormTraveller({
    state: defaultFormTraveller(),
    projectId: "prj",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    nextLabel: "P2-M01",
    existingNodeId: "m00",
    surveyRecordId: "survey-kept",
    stageName: "CS101_PierTable_Complete",
    surveyedOn: "2026-11-18",
    settingOutZ: { west: 1, center: 1, east: 1 },
    settingOutY: { west: 1, center: 1, east: 1 },
    siteZ: { west: 0, center: 0, east: 0 },
    siteY: { west: 0, center: 0, east: 0 },
    wetConcreteZ: { west: 0, center: 0, east: 0 },
    approvedAt: "2026-11-19T00:00:00.000Z",
  })
  assert.equal(kept.ok, true)
  if (!kept.ok) return
  const approved = approveFormTraveller({
    state: kept.state,
    projectId: "prj",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "p2",
    nextLabel: "P2",
    existingNodeId: "m00",
    surveyRecordId: "survey-other",
    stageName: "CS101_PierTable_Complete",
    surveyStageId: "3",
    surveyStageName: "CS3011_Seg01_FT-S Setting",
    surveyedOn: "2026-11-18",
    settingOutZ: { west: 25.227, center: 25.227, east: 25.227 },
    settingOutY: { west: -4.25, center: 0, east: 4.25 },
    siteZ: { west: 1, center: 5, east: 2 },
    siteY: { west: -3, center: 0, east: 3 },
    wetConcreteZ: { west: 4, center: 16, east: 7 },
    approvedAt: "2026-11-19T01:00:00.000Z",
    selfReferenced: true,
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) return
  assert.equal(approved.record.existingNodeId, "")
  assert.equal(approved.record.surveyRecordId, "")
  assert.equal(approved.record.stageName, "")
  assert.equal(approved.record.surveyedOn, "")
  assert.equal(approved.record.surveyStageId, "3")
  assert.equal(approved.record.surveyStageName, "CS3011_Seg01_FT-S Setting")
  assert.equal(approved.record.targetZ.center, 25.248)
  assert.equal(approved.record.siteY.west, -3)
  assert.equal(approved.record.targetY.west, -4.25)
  assert.equal(approved.state.byGroup["P684::P687"].nodes.m01.approved?.surveyRecordId, "survey-kept")
  const dependent = approveFormTraveller({
    state: defaultFormTraveller(),
    projectId: "prj",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "p2-s00",
    nextLabel: "P2-S00",
    existingNodeId: "",
    surveyRecordId: "",
    stageName: "",
    surveyedOn: "",
    settingOutZ: { west: 25, center: 25, east: 25 },
    settingOutY: { west: -4, center: 0, east: 4 },
    siteZ: { west: 0, center: 0, east: 0 },
    siteY: { west: 0, center: 0, east: 0 },
    wetConcreteZ: { west: 0, center: 0, east: 0 },
  })
  assert.equal(dependent.ok, false)
})

test("a missing saved F/T section loads as empty storage", () => {
  const loaded = applySaved({
    projectId: "prj",
    horizontal: freshState().horizontal,
    vertical: freshState().vertical,
  }, freshState())
  assert.deepEqual(loaded?.formTraveller, defaultFormTraveller())
})
