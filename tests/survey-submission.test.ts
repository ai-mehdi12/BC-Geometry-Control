import assert from "node:assert/strict"
import test from "node:test"
import { buildErectionSheet, targetElevationM } from "../src/lib/erection-sheet"
import { SURVEY_TAB_LABELS } from "../src/lib/navigation"
import type { SettingOutTable } from "../src/lib/setting-out"
import {
  cancelNodeSurvey,
  cancelSurveysForNodes,
  chosenErectionRecords,
  displayedSurvey,
  editorDraft,
  emptySurveyDraft,
  erectionRecords,
  normalizeSurveys,
  collapseSurveyRecords,
  pasteSurveyCoordinates,
  segmentSurveyDate,
  segmentSurveyStatus,
  surveySubmissionDay,
  SURVEY_LOCKED_MESSAGE,
  submitNodeSurvey,
  surveyCancellationAuthorized,
  surveyTargetGlobalReady,
  surveyTargetGlobalXY,
  targetStageControlLineMm,
  writeSurveyDraft,
  type SurveyState,
} from "../src/lib/survey-submission"

function point(x: number | null, y: number | null, z: number | null) {
  return { x, y, z }
}

function settingOut(): SettingOutTable {
  const triple = (y: number, z: number) => ({ x: 0, y, z })
  return {
    nodes: [
      {
        id: "bcm#0",
        label: "P2-M00",
        localReady: true,
        note: "",
        global: { center: triple(0, 25), east: triple(4, 25.1), west: triple(-4, 24.9) },
        local: { center: triple(0, 25), east: triple(4.25, 25.1), west: triple(-4.25, 24.9) },
      },
      {
        id: "bcm#1",
        label: "P3-M00",
        localReady: true,
        note: "",
        global: { center: triple(0, 30), east: triple(4, 30), west: triple(-4, 30) },
        local: { center: triple(0, 30), east: triple(4.25, 30), west: triple(-4.25, 30) },
      },
    ],
    notes: [],
    localBlocked: false,
  }
}

function draftFor(stageId: string, z: number) {
  const base = emptySurveyDraft()
  return {
    ...base,
    stageId,
    surveyedOn: "2026-11-17",
    temperatureC: 26.5,
    west: point(-1, -4.2, z),
    center: point(0, 0.01, z + 0.002),
    east: point(1, 4.2, z - 0.001),
  }
}

test("Cast & Survey opens on Survey Submission", () => {
  assert.deepEqual(SURVEY_TAB_LABELS, ["Survey Submission"])
})

test("survey targets use Setting Out global X and Y for West Center and East", () => {
  const targets = surveyTargetGlobalXY(settingOut().nodes[0])
  assert.equal(targets.west.x, 0)
  assert.equal(targets.west.y, -4)
  assert.equal(targets.center.x, 0)
  assert.equal(targets.center.y, 0)
  assert.equal(targets.east.x, 0)
  assert.equal(targets.east.y, 4)
  assert.equal(surveyTargetGlobalReady(settingOut().nodes[0]), true)
  assert.equal(surveyTargetGlobalReady(undefined), false)
})

test("a submitted survey stores the calendar day of the submission", () => {
  const submitted = submitNodeSurvey({
    surveys: writeSurveyDraft({ group: 0, byGroup: {} }, "P2::P3", "bcm#0", { ...draftFor("1", 25), surveyedOn: "2026-05-12" }),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 10,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-12-17T07:30:00.000Z",
  })
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  assert.equal(submitted.surveys.byGroup["P2::P3"].nodes["bcm#0"].approved?.surveyedOn, surveySubmissionDay("2026-12-17T07:30:00.000Z"))
})

test("each node keeps its own stage, measurements, and draft", () => {
  let surveys: SurveyState = { group: 0, byGroup: {} }
  surveys = writeSurveyDraft(surveys, "P2::P3", "bcm#0", draftFor("1", 25))
  surveys = writeSurveyDraft(surveys, "P2::P3", "bcm#1", draftFor("4", 30))
  assert.equal(segmentSurveyStatus(surveys.byGroup["P2::P3"].nodes["bcm#0"], false), "Not Cast")
  assert.equal(segmentSurveyStatus(surveys.byGroup["P2::P3"].nodes["bcm#0"], true), "Ready")
  assert.equal(segmentSurveyDate(surveys.byGroup["P2::P3"].nodes["bcm#0"], "Ready"), "")
  assert.equal(editorDraft(surveys.byGroup["P2::P3"].nodes["bcm#0"]).stageId, "1")
  assert.equal(editorDraft(surveys.byGroup["P2::P3"].nodes["bcm#1"]).stageId, "4")
  assert.equal(surveys.byGroup["P2::P3"].nodes["bcm#1"].draft?.temperatureC, 26.5)
  surveys = writeSurveyDraft(surveys, "P2::P3", "bcm#0", { ...draftFor("2", 25), surveyedOn: "2026-11-18", temperatureC: 21 })
  assert.equal(editorDraft(surveys.byGroup["P2::P3"].nodes["bcm#1"]).stageId, "4")
  assert.equal(editorDraft(surveys.byGroup["P2::P3"].nodes["bcm#1"]).surveyedOn, "2026-11-17")
  assert.equal(erectionRecords(surveys, "P2::P3").length, 0)
})

test("Excel paste fills coordinates, keeps blanks empty, and ignores control-point labels", () => {
  const pasted = pasteSurveyCoordinates(emptySurveyDraft(), "west", "x", [
    ["CP", "X (m)", "Y (m)", "Z (m)"],
    ["West", "-1.5", "0", ""],
    ["Center", "0.25", "", "25.125"],
    ["East", "2", "4.25", "-3.5"],
  ])
  assert.deepEqual(pasted.west, { x: -1.5, y: 0, z: null })
  assert.deepEqual(pasted.center, { x: 0.25, y: null, z: 25.125 })
  assert.deepEqual(pasted.east, { x: 2, y: 4.25, z: -3.5 })
  const letters = pasteSurveyCoordinates(emptySurveyDraft(), "west", "x", [
    ["CP", "X (m)", "Y (m)", "Z (m)"],
    ["A", "-1.5", "0", ""],
    ["B", "0.25", "", "25.125"],
    ["C", "2", "4.25", "-3.5"],
  ])
  assert.deepEqual(letters.west, pasted.west)
  assert.deepEqual(letters.center, pasted.center)
  assert.deepEqual(letters.east, pasted.east)
})

test("submission fixes the stage target and a later control line does not move it", () => {
  const surveys = writeSurveyDraft({ group: 0, byGroup: {} }, "P2::P3", "bcm#0", draftFor("3", 25.01))
  const submitted = submitNodeSurvey({
    surveys,
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 10,
    settingOutZ: { center: 25, east: 25.1, west: 24.9 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
    targetGlobalX: { west: -4, center: 0, east: 4 },
    targetGlobalY: { west: -4.25, center: 0, east: 4.25 },
    submittedAt: "2026-11-17T00:00:00.000Z",
  })
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const approved = submitted.surveys.byGroup["P2::P3"].nodes["bcm#0"].approved
  assert.equal(approved?.stageName, "After Prestressing")
  assert.equal(approved?.controlLineMm, 10)
  assert.equal(approved?.targetZ.center, 25.01)
  assert.equal(approved?.targetY.west, -4.25)
  assert.equal(segmentSurveyStatus(submitted.surveys.byGroup["P2::P3"].nodes["bcm#0"], false), "Cast")
  assert.equal(segmentSurveyDate(submitted.surveys.byGroup["P2::P3"].nodes["bcm#0"], "Cast"), "2026-11-17")
  const sheet = buildErectionSheet({
    ids: ["bcm#0", "bcm#1"],
    labels: ["P2-M00", "P3-M00"],
    stationX: [12, 40],
    settingOut: {
      ...settingOut(),
      nodes: settingOut().nodes.map((node) => ({
        ...node,
        global: {
          center: { ...node.global.center, z: (node.global.center.z || 0) + 5 },
          east: { ...node.global.east, z: (node.global.east.z || 0) + 5 },
          west: { ...node.global.west, z: (node.global.west.z || 0) + 5 },
        },
      })),
    },
    surveys: erectionRecords(submitted.surveys, "P2::P3"),
  })
  assert.equal(sheet.nodes[0].targetZ.center, 25.01)
  assert.equal(sheet.nodes[0].controlLineMm, 10)
  assert.equal(sheet.nodes[0].surveyZ.center, 25.012)
  assert.equal(sheet.nodes[0].surveyY.west, -4.2)
  assert.equal(sheet.nodes[0].targetY.west, -4.25)
  assert.equal(sheet.nodes[0].errorZ.center, (25.012 - 25.01) * 1000)
  assert.equal(sheet.nodes[0].errorY.west, (-4.2 - -4.25) * 1000)
  assert.equal(sheet.nodes[0].temperatureC, 26.5)
  assert.equal(sheet.nodes[0].surveyedOn, surveySubmissionDay("2026-11-17T00:00:00.000Z"))
  assert.equal(sheet.nodes[1].controlLineMm, null)
  assert.equal(sheet.nodes[1].surveyZ.center, null)
  const blocked = submitNodeSurvey({
    surveys,
    bcmKey: "P2::P3",
    nodeId: "bcm#1",
    nodeLabel: "P3-M00",
    stageName: "FT Launching",
    controlLineMm: null,
    settingOutZ: { center: 30, east: 30, west: 30 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
  })
  assert.equal(blocked.ok, false)
})

test("cancelling a submitted survey restores Ready and removes erection records", () => {
  const first = submitNodeSurvey({
    surveys: writeSurveyDraft({ group: 0, byGroup: {} }, "P2::P3", "bcm#0", draftFor("3", 25)),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 10,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-17T00:00:00.000Z",
  })
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(surveyCancellationAuthorized({ bcmKey: "P2::P3", nodeId: "bcm#0" }).ok, true)
  const cancelled = cancelNodeSurvey({
    surveys: first.surveys,
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  const node = cancelled.surveys.byGroup["P2::P3"].nodes["bcm#0"]
  assert.equal(node.approved, null)
  assert.equal(node.history.length, 0)
  assert.equal(node.draft?.center.z, 25.002)
  assert.equal(segmentSurveyStatus(node, true), "Ready")
  assert.equal(segmentSurveyStatus(node, false), "Not Cast")
  assert.equal(erectionRecords(cancelled.surveys, "P2::P3").length, 0)
  const again = submitNodeSurvey({
    surveys: writeSurveyDraft(cancelled.surveys, "P2::P3", "bcm#0", { ...draftFor("3", 25.01), stageId: "3" }),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 12,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-18T00:00:00.000Z",
  })
  assert.equal(again.ok, true)
  if (!again.ok) return
  assert.equal(again.surveys.byGroup["P2::P3"].nodes["bcm#0"].history.length, 0)
  assert.equal(again.surveys.byGroup["P2::P3"].nodes["bcm#0"].approved?.controlLineMm, 12)
  assert.equal(erectionRecords(again.surveys, "P2::P3").length, 1)
})

test("a cancelled casting approval clears the submitted survey and a later approval stays Ready", () => {
  const first = submitNodeSurvey({
    surveys: writeSurveyDraft({ group: 0, byGroup: {} }, "P2::P3", "bcm#0", draftFor("3", 25)),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 10,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-17T00:00:00.000Z",
    role: "SUPERVISOR",
  })
  assert.equal(first.ok, true)
  if (!first.ok) return
  const cleared = cancelSurveysForNodes(first.surveys, [{ bcmKey: "P2::P3", nodeId: "bcm#0", nodeLabel: "P2-M00" }], "SUPERVISOR")
  const node = cleared.byGroup["P2::P3"].nodes["bcm#0"]
  assert.equal(node.approved, null)
  assert.equal(node.history.length, 0)
  assert.equal(segmentSurveyStatus(node, false), "Not Cast")
  assert.equal(segmentSurveyStatus(node, true), "Ready")
  assert.equal(erectionRecords(cleared, "P2::P3").length, 0)
  const untouched = cancelSurveysForNodes(cleared, [{ bcmKey: "P2::P3", nodeId: "bcm#0" }], "SUPERVISOR")
  assert.equal(untouched.byGroup["P2::P3"].nodes["bcm#0"].approved, null)
})

test("a second submission does not replace the submitted survey record", () => {
  const named = { ...draftFor("3", 25), checkedBy: "Onido, Rene", approvedBy: "Lee, Mina", reviewedBy: "Park, Jun" }
  const first = submitNodeSurvey({
    surveys: writeSurveyDraft({ group: 0, byGroup: {} }, "P2::P3", "bcm#0", named),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 10,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-17T00:00:00.000Z",
  })
  assert.equal(first.ok, true)
  if (!first.ok) return
  const blocked = submitNodeSurvey({
    surveys: writeSurveyDraft(first.surveys, "P2::P3", "bcm#0", { ...draftFor("5", 25.2), stageId: "5" }),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "FT Launching",
    controlLineMm: -4,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-18T00:00:00.000Z",
  })
  assert.equal(blocked.ok, false)
  if (blocked.ok) return
  assert.equal(blocked.message, SURVEY_LOCKED_MESSAGE)
  assert.equal(first.surveys.byGroup["P2::P3"].nodes["bcm#0"].approved?.stageName, "After Prestressing")
  const overtyped = writeSurveyDraft(first.surveys, "P2::P3", "bcm#0", { ...draftFor("5", 99), stageId: "5" })
  assert.equal(displayedSurvey(overtyped.byGroup["P2::P3"].nodes["bcm#0"]).west.z, 25)
  assert.equal(overtyped.byGroup["P2::P3"].nodes["bcm#0"].approved?.west.z, 25)
  assert.equal(segmentSurveyStatus(overtyped.byGroup["P2::P3"].nodes["bcm#0"], true), "Cast")
  const kept = first.surveys.byGroup["P2::P3"].nodes["bcm#0"]
  assert.equal(kept.history.length, 0)
  assert.equal(kept.approved?.stageName, "After Prestressing")
  assert.equal(kept.approved?.controlLineMm, 10)
  assert.equal(kept.approved?.west.z, 25)
  assert.equal(kept.approved?.checkedBy, "Onido, Rene")
  assert.equal(kept.approved?.approvedBy, "Lee, Mina")
  assert.equal(kept.approved?.reviewedBy, "Park, Jun")
  assert.equal(erectionRecords(first.surveys, "P2::P3").length, 1)
  assert.equal(erectionRecords(first.surveys, "P2::P3")[0].stageName, "After Prestressing")
  const reloaded = normalizeSurveys(JSON.parse(JSON.stringify(first.surveys)))
  assert.equal(reloaded.byGroup["P2::P3"].nodes["bcm#0"].approved?.checkedBy, "Onido, Rene")
  assert.equal(reloaded.byGroup["P2::P3"].nodes["bcm#0"].approved?.west.z, 25)
})

test("a stored survey without confirmation names reloads with empty names", () => {
  const submitted = submitNodeSurvey({
    surveys: writeSurveyDraft({ group: 0, byGroup: {} }, "P2::P3", "bcm#0", draftFor("3", 25)),
    bcmKey: "P2::P3",
    nodeId: "bcm#0",
    nodeLabel: "P2-M00",
    stageName: "After Prestressing",
    controlLineMm: 10,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-17T00:00:00.000Z",
  })
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const raw = JSON.parse(JSON.stringify(submitted.surveys))
  const approved = raw.byGroup["P2::P3"].nodes["bcm#0"].approved
  delete approved.checkedBy
  delete approved.approvedBy
  delete approved.reviewedBy
  const loaded = normalizeSurveys(raw)
  const record = loaded.byGroup["P2::P3"].nodes["bcm#0"]
  assert.equal(record.approved?.checkedBy, "")
  assert.equal(record.approved?.approvedBy, "")
  assert.equal(record.approved?.reviewedBy, "")
  assert.equal(record.approved?.west.z, 25)
  assert.equal(displayedSurvey(record).checkedBy, "")
  assert.equal(record.history.length, 0)
})

test("stage target uses the camber-free base once and stays fixed after submission", () => {
  assert.equal(targetElevationM(28.177, 4), 28.181)
  assert.equal(targetElevationM(28.177, -6), 28.171)
  assert.equal(targetElevationM(28.177, 0), 28.177)
  const camberMm = 4
  const controlLine = 0 + camberMm
  const withCamber = 28.177 + camberMm / 1000
  assert.equal(targetElevationM(28.177, controlLine), 28.181)
  assert.ok(Math.abs(withCamber + controlLine / 1000 - 28.185) < 1e-12)
  const previewA = targetElevationM(28.177, 4)
  const previewB = targetElevationM(28.177, -6)
  assert.notEqual(previewA, previewB)
  let surveys = writeSurveyDraft({ group: 0, byGroup: {} }, "P684::P687", "bcm#0", draftFor("0", 28.2))
  assert.equal(erectionRecords(surveys, "P684::P687").length, 0)
  surveys = writeSurveyDraft(surveys, "P684::P687", "bcm#0", { ...draftFor("1", 28.2), stageId: "1" })
  assert.equal(erectionRecords(surveys, "P684::P687").length, 0)
  const submitted = submitNodeSurvey({
    surveys,
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS101_PierTable_Complete",
    controlLineMm: 4,
    baseElevation: 28.177,
    projectId: "prj-north",
    packageName: "P684_P687",
    settingOutZ: { center: 28.181, east: 28.181, west: 28.181 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
    targetGlobalX: { west: -4, center: 0, east: 4 },
    targetGlobalY: { west: -4, center: 0, east: 4 },
    submittedAt: "2026-11-18T01:00:00.000Z",
  })
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const record = submitted.surveys.byGroup["P684::P687"].nodes["bcm#0"].approved
  assert.equal(record?.projectId, "prj-north")
  assert.equal(record?.packageName, "P684_P687")
  assert.equal(record?.bcmKey, "P684::P687")
  assert.equal(record?.nodeId, "bcm#0")
  assert.equal(record?.nodeLabel, "P3")
  assert.equal(record?.stageId, "1")
  assert.equal(record?.stageName, "CS101_PierTable_Complete")
  assert.equal(record?.controlLineMm, 4)
  assert.equal(record?.baseElevation, 28.177)
  assert.equal(record?.targetZ.center, 28.181)
  assert.equal(record?.targetZ.east, 28.181)
  assert.equal(record?.targetZ.west, 28.181)
  assert.equal(record?.targetY.west, -4.25)
  assert.equal(record?.west.z, 28.2)
  assert.equal(record?.surveyedOn, surveySubmissionDay("2026-11-18T01:00:00.000Z"))
  assert.equal(record?.temperatureC, 26.5)
  assert.ok(record?.id)
  const sheet = buildErectionSheet({
    ids: ["bcm#0", "bcm#1"],
    labels: ["P3", "P4"],
    stationX: [10, 20],
    settingOut: {
      ...settingOut(),
      nodes: settingOut().nodes.map((node) => ({
        ...node,
        global: {
          center: { ...node.global.center, z: 90 },
          east: { ...node.global.east, z: 90 },
          west: { ...node.global.west, z: 90 },
        },
      })),
    },
    surveys: erectionRecords(submitted.surveys, "P684::P687"),
  })
  const node = sheet.nodes[0]
  assert.equal(node.controlLineMm, 4)
  assert.equal(node.targetZ.center, 28.181)
  assert.equal(node.targetZ.east, 28.181)
  assert.equal(node.targetZ.west, 28.181)
  assert.equal(node.targetY.west, -4)
  assert.equal(node.targetY.center, 0)
  assert.equal(node.targetY.east, 4)
  assert.equal(node.surveyZ.west, 28.2)
  assert.equal(node.surveyY.west, -4.2)
  assert.equal(node.errorZ.center, ((node.surveyZ.center || 0) - (node.targetZ.center || 0)) * 1000)
  assert.ok((node.errorZ.center || 0) > 0)
  assert.equal(node.errorY.west, ((node.surveyY.west || 0) - (node.targetY.west || 0)) * 1000)
  assert.equal(node.temperatureC, 26.5)
  assert.equal(node.surveyedOn, surveySubmissionDay("2026-11-18T01:00:00.000Z"))
  assert.equal(node.stageName, "CS101_PierTable_Complete")
  assert.equal(sheet.nodes[1].controlLineMm, null)
  assert.equal(sheet.nodes[1].targetZ.center, null)
  assert.equal(sheet.nodes[1].surveyZ.center, null)
  assert.equal(sheet.nodes[1].errorZ.center, null)
  assert.equal(sheet.nodes[1].stageName, "")
  const second = submitNodeSurvey({
    surveys: writeSurveyDraft(submitted.surveys, "P684::P687", "bcm#0", { ...draftFor("2", 28.1), stageId: "2", surveyedOn: "2026-11-19", temperatureC: 21, checkedBy: "Replacement" }),
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS102_Segment_Casting",
    controlLineMm: -6,
    baseElevation: 28.177,
    projectId: "prj-north",
    packageName: "P684_P687",
    settingOutZ: { center: 28.177, east: 28.177, west: 28.177 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
    submittedAt: "2026-11-19T00:00:00.000Z",
  })
  assert.equal(second.ok, false)
  const kept = submitted.surveys.byGroup["P684::P687"].nodes["bcm#0"]
  assert.equal(kept.history.length, 0)
  assert.equal(kept.approved?.controlLineMm, 4)
  assert.equal(kept.approved?.surveyedOn, surveySubmissionDay("2026-11-18T01:00:00.000Z"))
  assert.equal(kept.approved?.temperatureC, 26.5)
  assert.equal(kept.approved?.targetZ.center, 28.181)
  assert.equal(kept.approved?.checkedBy, "")
  const records = erectionRecords(submitted.surveys, "P684::P687")
  assert.equal(records.length, 1)
  const latest = chosenErectionRecords(records, {})
  assert.equal(latest[0].controlLineMm, 4)
  assert.equal(latest[0].stageName, "CS101_PierTable_Complete")
  const otherBcm = submitNodeSurvey({
    surveys: writeSurveyDraft({ group: 0, byGroup: {} }, "P685::P688", "bcm#0", draftFor("0", 10)),
    bcmKey: "P685::P688",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS101_PierTable_Complete",
    controlLineMm: 9,
    baseElevation: 10,
    projectId: "prj-south",
    packageName: "P684_P687",
    settingOutZ: { center: 10, east: 10, west: 10 },
    settingOutY: { center: 0, east: 1, west: -1 },
    submittedAt: "2026-11-18T02:00:00.000Z",
  })
  assert.equal(otherBcm.ok, true)
  if (!otherBcm.ok) return
  assert.equal(erectionRecords(submitted.surveys, "P685::P688").length, 0)
  assert.equal(erectionRecords(otherBcm.surveys, "P684::P687").length, 0)
  assert.notEqual(otherBcm.surveys.byGroup["P685::P688"].nodes["bcm#0"].approved?.projectId, record?.projectId)
  const missingLine = submitNodeSurvey({
    surveys,
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS100_Pier_Complete",
    controlLineMm: null,
    baseElevation: 28.177,
    settingOutZ: { center: 28.177, east: 28.177, west: 28.177 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
  })
  assert.equal(missingLine.ok, false)
  const zeroLine = submitNodeSurvey({
    surveys,
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS100_Pier_Complete",
    controlLineMm: 0,
    baseElevation: 28.177,
    settingOutZ: { center: 28.177, east: 28.177, west: 28.177 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
    submittedAt: "2026-11-18T03:00:00.000Z",
  })
  assert.equal(zeroLine.ok, true)
  if (!zeroLine.ok) return
  assert.equal(zeroLine.surveys.byGroup["P684::P687"].nodes["bcm#0"].approved?.targetZ.center, 28.177)
  const missingBase = submitNodeSurvey({
    surveys,
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS100_Pier_Complete",
    controlLineMm: 4,
    baseElevation: null,
    settingOutZ: { center: null, east: null, west: null },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
  })
  assert.equal(missingBase.ok, false)
  const missingY = submitNodeSurvey({
    surveys,
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P3",
    stageName: "CS100_Pier_Complete",
    controlLineMm: 4,
    baseElevation: 28.177,
    settingOutZ: { center: 28.177, east: 28.177, west: 28.177 },
    settingOutY: { center: null, east: 4.25, west: -4.25 },
  })
  assert.equal(missingY.ok, false)
  assert.equal(erectionRecords(surveys, "P684::P687").length, 0)
})

test("a later submission is rejected and the stored casting approval stays in place", () => {
  const surveys = writeSurveyDraft(undefined, "P684::P687", "bcm#0", draftFor("1", 28.2))
  const first = submitNodeSurvey({
    surveys,
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P2-S00",
    stageName: "CS3011_Seg01_FT-S Setting",
    controlLineMm: 4,
    baseElevation: 28.177,
    castingApprovalId: "approval-a",
    settingOutZ: { center: 28.177, east: 28.177, west: 28.177 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
    submittedAt: "2026-11-20T00:00:00.000Z",
  })
  assert.equal(first.ok, true)
  if (!first.ok) return
  const second = submitNodeSurvey({
    surveys: writeSurveyDraft(first.surveys, "P684::P687", "bcm#0", { ...draftFor("9", 28.1), stageId: "9" }),
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P2-S00",
    stageName: "CS3018_Seg01_PS",
    controlLineMm: 4,
    baseElevation: 28.177,
    castingApprovalId: "approval-b",
    settingOutZ: { center: 28.177, east: 28.177, west: 28.177 },
    settingOutY: { center: 0, east: 4.25, west: -4.25 },
    submittedAt: "2026-11-21T00:00:00.000Z",
  })
  assert.equal(second.ok, false)
  const node = first.surveys.byGroup["P684::P687"].nodes["bcm#0"]
  assert.equal(node.history.length, 0)
  assert.equal(node.approved?.surveyedOn, surveySubmissionDay("2026-11-20T00:00:00.000Z"))
  assert.equal(node.approved?.stageId, "1")
  assert.equal(node.approved?.stageName, "CS3011_Seg01_FT-S Setting")
  assert.equal(node.approved?.castingApprovalId, "approval-a")
  assert.equal(erectionRecords(first.surveys, "P684::P687").some((record) => record.stageName === "CS3011_Seg01_FT-S Setting"), true)
  const reloaded = normalizeSurveys(JSON.parse(JSON.stringify(first.surveys).replace('"castingApprovalId":"approval-a"', '"legacy":true')))
  assert.equal(reloaded.byGroup["P684::P687"].nodes["bcm#0"].approved?.stageName, "CS3011_Seg01_FT-S Setting")
  assert.equal(reloaded.byGroup["P684::P687"].nodes["bcm#0"].approved?.castingApprovalId, "")
})

test("duplicate survey records keep the latest submission timestamp and report an ambiguous pair", () => {
  const older = submitNodeSurvey({
    surveys: writeSurveyDraft(undefined, "P684::P687", "bcm#0", { ...draftFor("1", 25), surveyedOn: "2026-11-23" }),
    bcmKey: "P684::P687",
    nodeId: "bcm#0",
    nodeLabel: "P2-S00",
    stageName: "Earlier stage",
    controlLineMm: 2,
    baseElevation: 25,
    settingOutZ: { center: 25, east: 25, west: 25 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-18T00:00:00.000Z",
  })
  const other = submitNodeSurvey({
    surveys: writeSurveyDraft(undefined, "P684::P687", "bcm#1", draftFor("1", 30)),
    bcmKey: "P684::P687",
    nodeId: "bcm#1",
    nodeLabel: "P2-S01",
    stageName: "Other segment",
    controlLineMm: 1,
    baseElevation: 30,
    settingOutZ: { center: 30, east: 30, west: 30 },
    settingOutY: { center: 0, east: 4, west: -4 },
    submittedAt: "2026-11-19T00:00:00.000Z",
  })
  assert.equal(older.ok, true)
  assert.equal(other.ok, true)
  if (!older.ok || !other.ok) return
  const previous = older.surveys.byGroup["P684::P687"].nodes["bcm#0"].approved
  const latest = {
    ...previous,
    id: "latest-id",
    stageName: "Latest stage",
    surveyedOn: "2026-11-10",
    submittedAt: "2026-11-24T00:00:00.000Z",
    temperatureC: 18,
  }
  const raw = {
    group: 0,
    byGroup: {
      "P684::P687": {
        selectedId: "bcm#0",
        nodes: {
          "bcm#0": {
            nodeId: "bcm#0",
            draft: null,
            approved: latest,
            history: [previous],
          },
          "bcm#1": other.surveys.byGroup["P684::P687"].nodes["bcm#1"],
        },
      },
      "P685::P688": older.surveys.byGroup["P684::P687"],
    },
  }
  const cleaned = collapseSurveyRecords(normalizeSurveys({
    ...raw,
    byGroup: {
      ...raw.byGroup,
      "P684::P687": raw.byGroup["P684::P687"],
    },
  }))
  const kept = cleaned.surveys.byGroup["P684::P687"].nodes["bcm#0"]
  assert.equal(cleaned.review.length, 0)
  assert.equal(kept.history.length, 0)
  assert.equal(kept.approved?.stageName, "Latest stage")
  assert.equal(kept.approved?.surveyedOn, "2026-11-10")
  assert.equal(kept.approved?.temperatureC, 18)
  assert.equal(kept.approved?.submittedAt, "2026-11-24T00:00:00.000Z")
  assert.equal(cleaned.surveys.byGroup["P684::P687"].nodes["bcm#1"].approved?.stageName, "Other segment")
  assert.equal(cleaned.surveys.byGroup["P685::P688"].nodes["bcm#0"].approved?.stageName, "Earlier stage")
  const tied = collapseSurveyRecords(normalizeSurveys({
    group: 0,
    byGroup: {
      "P684::P687": {
        selectedId: "bcm#0",
        nodes: {
          "bcm#0": {
            nodeId: "bcm#0",
            draft: null,
            approved: { ...latest, submittedAt: "2026-11-24T00:00:00.000Z" },
            history: [{ ...previous, submittedAt: "2026-11-24T00:00:00.000Z" }],
          },
        },
      },
    },
  }))
  assert.equal(tied.review.length, 1)
  assert.match(tied.review[0].reason, /same submission timestamp/)
  assert.equal(tied.surveys.byGroup["P684::P687"].nodes["bcm#0"].history.length, 1)
  const missing = collapseSurveyRecords(normalizeSurveys({
    group: 0,
    byGroup: {
      "P684::P687": {
        selectedId: "bcm#0",
        nodes: {
          "bcm#0": {
            nodeId: "bcm#0",
            draft: null,
            approved: { ...latest, submittedAt: "" },
            history: [previous],
          },
        },
      },
    },
  }))
  assert.equal(missing.review.length, 1)
  assert.match(missing.review[0].reason, /missing a submission timestamp/)
  assert.equal(missing.surveys.byGroup["P684::P687"].nodes["bcm#0"].history.length, 1)
})

test("target Z uses the Target Stage control line and the same camber-free base", () => {
  const stages = [
    { name: "CS102_PierTable_Prestress", controlLineMm: 4 },
    { name: "CS4000_10000day", controlLineMm: -6 },
  ]
  const base = 30.2757
  const line = targetStageControlLineMm(stages, "CS4000_10000day")
  assert.equal(line, -6)
  assert.equal(targetElevationM(base, line), base + -6 / 1000)
  assert.equal(targetStageControlLineMm(stages, "CS102_PierTable_Prestress"), 4)
  assert.equal(targetStageControlLineMm(stages, ""), null)
  assert.equal(targetStageControlLineMm([{ name: "CS4000_10000day", controlLineMm: null }], "CS4000_10000day"), null)
})
