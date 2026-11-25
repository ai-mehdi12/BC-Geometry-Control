import assert from "node:assert/strict"
import test from "node:test"
import { applyCastingReferences } from "../src/lib/geometry/casting-reference"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { layoutMethodB, methodBLocalX, nodeStorageId } from "../src/lib/geometry/method-b"
import { buildProfile } from "../src/lib/geometry/vertical"
import { ERECTION_ROWS, ERECTION_SIDES, buildErectionSheet, erectionErrorMm, targetElevationM, type ErectionSurveyRecord } from "../src/lib/erection-sheet"
import { CASTING_TAB_LABELS, PREPARATION_TAB_LABELS } from "../src/lib/navigation"
import { buildSettingOutTable } from "../src/lib/setting-out"

function ip(x: number, y: number, r = 0) {
  return { x, y, r, l1: 0, l2: 0 }
}

function frame(adjustmentMm: number) {
  const geom = buildAlignment([ip(0, 0), ip(300, 0)])
  const profile = buildProfile([
    { station: 0, level: 31.459, lvc: 0 },
    { station: 300, level: 32.459, lvc: 0 },
  ])
  const lengths = [100, 100]
  const laid = layoutMethodB({
    piers: [
      { name: "P1", station: 0 },
      { name: "P2", station: 100 },
      { name: "P3", station: 200 },
    ],
    gap: 0.05,
    segments: [
      { label: "P1_End", length: lengths[0] },
      { label: "P2", length: lengths[1] },
    ],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P3_End",
  })
  const ids = laid.joints.map((_, index) => nodeStorageId("P1::P3", index, laid.joints.length))
  const references = { first: [ids[1]], assign: { [ids[0]]: ids[1], [ids[2]]: ids[1] } }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  const settingOut = buildSettingOutTable({
    labels: oriented.nodes.map((node) => node.label),
    joints: oriented.joints,
    ids,
    references,
    geom,
    adjustmentMm,
  })
  return { oriented, ids, settingOut, localX: methodBLocalX(lengths, 0.05) }
}

function blankSurveyCells(node: ReturnType<typeof buildErectionSheet>["nodes"][number]) {
  assert.equal(node.controlLineMm, null)
  assert.equal(node.stageId, "")
  assert.equal(node.stageName, "")
  assert.deepEqual(node.targetZ, { center: null, east: null, west: null })
  assert.deepEqual(node.surveyZ, { center: null, east: null, west: null })
  assert.deepEqual(node.surveyY, { center: null, east: null, west: null })
  assert.deepEqual(node.errorZ, { center: null, east: null, west: null })
  assert.deepEqual(node.errorY, { center: null, east: null, west: null })
  assert.deepEqual(node.targetY, { center: null, east: null, west: null })
  assert.equal(node.temperatureC, null)
  assert.equal(node.surveyedOn, "")
}

test("Casting Control lists the erection sheet after Setting Out Coordinates", () => {
  assert.deepEqual(CASTING_TAB_LABELS, ["Setting Out Coordinates", "Erection Control and Survey History", "F/T Setting Target"])
  assert.deepEqual(PREPARATION_TAB_LABELS, ["Information", "Alignment", "Span", "Segment", "Construction Stage Deflection", "Control Line"])
  assert.equal(ERECTION_ROWS.some((row) => /correction/i.test(`${row.item} ${row.description}`)), false)
  assert.deepEqual(ERECTION_SIDES, ["West", "Center", "East"])
  assert.deepEqual(ERECTION_ROWS.map((row) => [row.item, row.description, row.unit, row.span, row.itemRows]), [
    ["1. Station", "Longitudinal (X)", "m", "node", 1],
    ["2. Theoretical Elevation", "Vertical (Z)", "m", "point", 1],
    ["3. Control Line Value", "Vertical (Z)", "mm", "node", 1],
    ["4. Target Elevation", "Vertical (Z)", "m", "point", 2],
    ["", "Lateral (Y)", "m", "point", 0],
    ["5. Survey", "Vertical (Z)", "m", "point", 2],
    ["", "Lateral (Y)", "m", "point", 0],
    ["6. Erection Error", "Vertical (Z)", "mm", "point", 2],
    ["", "Lateral (Y)", "mm", "point", 0],
    ["7. Temperature", "For record", "°C", "node", 1],
    ["8. Survey Date", "For record", "Date", "node", 1],
    ["9. Construction Stage", "Construction Stage", "—", "node", 1],
  ])
})

test("the sheet uses segment labels, Method B stations, and adjusted setting-out coordinates", () => {
  const { oriented, ids, settingOut, localX } = frame(10)
  const sheet = buildErectionSheet({
    ids,
    labels: oriented.nodes.map((node) => node.label),
    stationX: oriented.localX,
    settingOut,
  })
  assert.deepEqual(sheet.nodes.map((node) => node.label), ["P1_End", "P2", "P3_End"])
  sheet.nodes.forEach((node, index) => {
    assert.equal(node.id, ids[index])
    assert.equal(node.stationX, localX[index])
    assert.equal(node.stationX, oriented.localX[index])
    assert.equal(node.theoreticalZ.center, settingOut.nodes[index].global.center.z)
    assert.equal(node.theoreticalZ.east, settingOut.nodes[index].global.east.z)
    assert.equal(node.theoreticalZ.west, settingOut.nodes[index].global.west.z)
    blankSurveyCells(node)
  })
  assert.ok(Math.abs((sheet.nodes[0].theoreticalZ.center || 0) - ((settingOut.nodes[0].global.center.z || 0))) < 1e-12)
  const unadjusted = buildSettingOutTable({
    labels: oriented.nodes.map((node) => node.label),
    joints: oriented.joints,
    ids,
    references: { first: [ids[1]], assign: { [ids[0]]: ids[1], [ids[2]]: ids[1] } },
    geom: buildAlignment([ip(0, 0), ip(300, 0)]),
    adjustmentMm: 0,
  })
  assert.ok(Math.abs((sheet.nodes[0].theoreticalZ.center || 0) - (unadjusted.nodes[0].global.center.z || 0) - 0.01) < 1e-12)
})

test("a missing reference leaves lateral Y blank and does not invent a control line", () => {
  const { oriented, ids, localX } = frame(0)
  const settingOut = buildSettingOutTable({
    labels: oriented.nodes.map((node) => node.label),
    joints: oriented.joints,
    ids,
    references: { first: [ids[1]], assign: {} },
    geom: buildAlignment([ip(0, 0), ip(300, 0)]),
    adjustmentMm: 0,
  })
  const sheet = buildErectionSheet({ ids, labels: oriented.nodes.map((node) => node.label), stationX: localX, settingOut })
  assert.equal(sheet.nodes[0].targetY.center, null)
  assert.equal(sheet.nodes[0].theoreticalZ.center, settingOut.nodes[0].global.center.z)
  assert.equal(sheet.nodes[1].targetY.center, null)
  blankSurveyCells(sheet.nodes[0])
  const remembered = (nodeId: string): ErectionSurveyRecord => ({
    nodeId,
    stageId: "1",
    stageName: "Stage",
    controlLineMm: 0,
    center: { verticalZ: null, lateralY: null },
    east: { verticalZ: null, lateralY: null },
    west: { verticalZ: null, lateralY: null },
    temperatureC: null,
    surveyedOn: "",
  })
  const withSurvey = buildErectionSheet({
    ids,
    labels: oriented.nodes.map((node) => node.label),
    stationX: localX,
    settingOut,
    surveys: [remembered(ids[0]), remembered(ids[1])],
  })
  assert.equal(withSurvey.nodes[0].targetY.center, null)
  assert.equal(withSurvey.nodes[1].targetY.center, 0)
})

test("each node's approved survey keeps its own stage and does not fill the other nodes", () => {
  const { oriented, ids, settingOut, localX } = frame(0)
  const survey = (nodeId: string, controlLineMm: number, verticalZ: number, lateralY: number): ErectionSurveyRecord => ({
    nodeId,
    stageId: `stage-${nodeId}`,
    stageName: nodeId === ids[0] ? "After Prestressing" : "FT Launching",
    controlLineMm,
    center: { verticalZ, lateralY },
    east: { verticalZ: verticalZ + 0.001, lateralY: lateralY + 1 },
    west: { verticalZ: null, lateralY: null },
    temperatureC: 26.5,
    surveyedOn: "2026-11-17",
  })
  const sheet = buildErectionSheet({
    ids,
    labels: oriented.nodes.map((node) => node.label),
    stationX: localX,
    settingOut,
    surveys: [survey(ids[0], 10, 31.4, -1), survey(ids[2], -4, 32.4, 2), { ...survey("other-bcm", 99, 1, 1), nodeId: "other-bcm" }],
  })
  const first = sheet.nodes[0]
  assert.equal(first.stageName, "After Prestressing")
  assert.equal(first.controlLineMm, 10)
  assert.equal(first.targetZ.center, targetElevationM(first.theoreticalZ.center, 10))
  assert.equal(first.errorZ.center, erectionErrorMm(first.targetZ.center, 31.4))
  assert.equal(first.errorY.center, erectionErrorMm(first.targetY.center, -1))
  assert.equal(first.errorZ.west, null)
  assert.equal(first.temperatureC, 26.5)
  assert.equal(first.surveyedOn, "2026-11-17")
  blankSurveyCells(sheet.nodes[1])
  assert.equal(sheet.nodes[2].stageName, "FT Launching")
  assert.equal(sheet.nodes[2].controlLineMm, -4)
  assert.notEqual(sheet.nodes[2].targetZ.center, first.targetZ.center)
})
