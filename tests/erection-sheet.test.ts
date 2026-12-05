import assert from "node:assert/strict"
import test from "node:test"
import { applyCastingReferences } from "../src/lib/geometry/casting-reference"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { layoutMethodB, methodBLocalX, nodeStorageId } from "../src/lib/geometry/method-b"
import { buildProfile } from "../src/lib/geometry/vertical"
import { ERECTION_ROWS, ERECTION_SIDES, buildErectionSheet, erectionErrorMm, type ErectionSurveyRecord } from "../src/lib/erection-sheet"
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
    methodLocalX: oriented.localX,
  })
  return { oriented, ids, settingOut, localX: methodBLocalX(lengths, 0.05) }
}

function blankSurveyCells(node: ReturnType<typeof buildErectionSheet>["nodes"][number]) {
  assert.equal(node.controlLineMm, null)
  assert.equal(node.stageId, "")
  assert.equal(node.stageName, "")
  const blank = { center: null, east: null, west: null }
  assert.deepEqual(node.targetX, blank)
  assert.deepEqual(node.targetY, blank)
  assert.deepEqual(node.targetZ, blank)
  assert.deepEqual(node.surveyX, blank)
  assert.deepEqual(node.surveyY, blank)
  assert.deepEqual(node.surveyZ, blank)
  assert.deepEqual(node.errorX, blank)
  assert.deepEqual(node.errorZ, blank)
  assert.deepEqual(node.errorY, blank)
  assert.equal(node.temperatureC, null)
  assert.equal(node.surveyedOn, "")
}

function globalRecord(nodeId: string, overrides: Partial<ErectionSurveyRecord> = {}): ErectionSurveyRecord {
  return {
    nodeId,
    stageId: "3",
    stageName: "After Prestressing",
    controlLineMm: 10,
    baseElevation: 31.459,
    center: { verticalZ: null, lateralY: null },
    east: { verticalZ: null, lateralY: null },
    west: { verticalZ: null, lateralY: null },
    temperatureC: 26.5,
    surveyedOn: "2026-11-17",
    targetZ: { west: 31.469, center: 31.469, east: 31.469 },
    targetGlobalX: { west: 97.45, center: 100, east: 102.55 },
    targetGlobalY: { west: 198.5, center: 200, east: 201.5 },
    surveyX: { west: 97.44, center: 100.01, east: 102.56 },
    surveyY: { west: 198.49, center: 200.002, east: 201.48 },
    surveyZ: { west: 31.468, center: 31.471, east: 31.47 },
    ...overrides,
  }
}

test("Casting Control lists the erection sheet after Setting Out Coordinates", () => {
  assert.deepEqual(CASTING_TAB_LABELS, ["Setting Out Coordinates", "Erection Control and Survey History", "F/T Setting Target"])
  assert.deepEqual(PREPARATION_TAB_LABELS, ["Information", "Alignment", "Span", "Segment", "Construction Stage Deflection", "Control Line"])
  assert.deepEqual(ERECTION_SIDES, ["West", "Center", "East"])
  assert.deepEqual(ERECTION_ROWS.map((row) => [row.item, row.description, row.unit, row.span, row.itemRows]), [
    ["1. Station", "Longitudinal (X)", "m", "node", 1],
    ["2. Theoretical Elevation", "Vertical (Z)", "m", "point", 1],
    ["3. Control Line Value", "Vertical (Z)", "mm", "node", 1],
    ["4. Target Coordinates", "Global X", "m", "point", 3],
    ["", "Global Y", "m", "point", 0],
    ["", "Z", "m", "point", 0],
    ["5. Survey Coordinates", "Global X", "m", "point", 3],
    ["", "Global Y", "m", "point", 0],
    ["", "Z", "m", "point", 0],
    ["6. Erection Error", "X", "mm", "point", 3],
    ["", "Y", "mm", "point", 0],
    ["", "Z", "mm", "point", 0],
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
})

test("rows 4 to 6 use frozen global target, survey, and erection errors", () => {
  const { oriented, ids, settingOut, localX } = frame(0)
  const record = globalRecord(ids[0])
  const sheet = buildErectionSheet({
    ids,
    labels: oriented.nodes.map((node) => node.label),
    stationX: localX,
    settingOut,
    surveys: [record],
  })
  const node = sheet.nodes[0]
  assert.deepEqual(node.targetX, record.targetGlobalX)
  assert.deepEqual(node.targetY, record.targetGlobalY)
  assert.deepEqual(node.targetZ, record.targetZ)
  assert.deepEqual(node.surveyX, record.surveyX)
  assert.deepEqual(node.surveyY, record.surveyY)
  assert.deepEqual(node.surveyZ, record.surveyZ)
  assert.equal(node.errorX.west, erectionErrorMm(record.targetGlobalX?.west ?? null, record.surveyX?.west ?? null))
  assert.equal(node.errorY.center, erectionErrorMm(record.targetGlobalY?.center ?? null, record.surveyY?.center ?? null))
  assert.equal(node.errorZ.center, erectionErrorMm(record.targetZ?.center ?? null, record.surveyZ?.center ?? null))
  blankSurveyCells(sheet.nodes[1])
})

test("legacy records without global targets leave X and Y blank", () => {
  const { oriented, ids, settingOut, localX } = frame(0)
  const legacy: ErectionSurveyRecord = {
    ...globalRecord(ids[0]),
    targetGlobalX: undefined,
    targetGlobalY: undefined,
    surveyX: undefined,
    surveyY: undefined,
    surveyZ: undefined,
    center: { verticalZ: 31.471, lateralY: 200.002 },
    east: { verticalZ: 31.47, lateralY: 201.48 },
    west: { verticalZ: 31.468, lateralY: 198.49 },
  }
  const sheet = buildErectionSheet({
    ids,
    labels: oriented.nodes.map((node) => node.label),
    stationX: localX,
    settingOut,
    surveys: [legacy],
  })
  const node = sheet.nodes[0]
  assert.deepEqual(node.targetX, { west: null, center: null, east: null })
  assert.deepEqual(node.surveyX, { west: null, center: null, east: null })
  assert.equal(node.targetZ.center, legacy.targetZ?.center)
  assert.equal(node.errorZ.center, null)
  assert.equal(node.errorY.center, null)
})