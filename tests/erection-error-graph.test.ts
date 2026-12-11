import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { buildErectionSheet, type ErectionSurveyRecord } from "../src/lib/erection-sheet"
import {
  erectionAlignmentGraphModel,
  erectionErrorGraphModel,
  erectionErrorTooltip,
  erectionGraphPlottableCenter,
  erectionLatestSurveyToleranceAssessment,
  erectionLatestSurveyToleranceValues,
  erectionToleranceAssessmentForPanel,
  finiteCenterError,
  type ErectionGraphContext,
} from "../src/lib/erection-error-graph"
import type { SettingOutNode, SettingOutTable } from "../src/lib/setting-out"

const stations = [0.05, 9, 11, 15.4, 19.8, 60, 78.2, 100, 130, 160]
const labels = ["P1_End", "P1_FSM", "P2-S10", "P2-S09", "P2-S08", "P2", "P2-M03", "P2-M01", "P3-S01", "P3"]
const piers = [
  { name: "P684", station: 1000 },
  { name: "P685", station: 1060 },
  { name: "P686", station: 1150 },
  { name: "P687", station: 1250 },
]

function model(input: {
  centerErrors: unknown[]
  labels?: string[]
  stationX?: (number | null)[]
  stageNames?: string[]
  surveyedOn?: string[]
  ids?: string[]
  referenceNodeIds?: string[]
  direction?: number
  bcmLength?: number
  pierRows?: { name: string; station: number }[]
}) {
  const count = input.centerErrors.length
  return erectionErrorGraphModel({
    labels: input.labels || labels.slice(0, count),
    stationX: input.stationX || stations.slice(0, count),
    centerErrors: input.centerErrors,
    stageNames: input.stageNames || Array(count).fill("CS100_Pier_Complete"),
    surveyedOn: input.surveyedOn || Array(count).fill("2026-11-17"),
    ids: input.ids,
    referenceNodeIds: input.referenceNodeIds,
    piers: input.pierRows || piers,
    direction: input.direction ?? 1,
    bcmLength: input.bcmLength ?? 250,
  })
}

function side(y: number, z: number) {
  return { x: 0, y, z }
}

function settingNode(id: string, label: string, z: number): SettingOutNode {
  return {
    id,
    label,
    localReady: true,
    note: "",
    global: { center: side(0, z), east: side(4, z), west: side(-4, z) },
    local: { center: side(0, 0), east: side(4.25, 0), west: side(-4.25, 0) },
  }
}

function survey(nodeId: string, stageName: string, centerZ: number | null, westZ: number | null, eastZ: number | null, centerY: number | null): ErectionSurveyRecord {
  return {
    nodeId,
    stageId: stageName,
    stageName,
    controlLineMm: 0,
    baseElevation: 20,
    center: { verticalZ: centerZ, lateralY: centerY },
    east: { verticalZ: eastZ, lateralY: 4.25 },
    west: { verticalZ: westZ, lateralY: -4.25 },
    temperatureC: 18,
    surveyedOn: "2026-11-17",
    targetZ: { center: 20, east: 20, west: 20 },
    targetGlobalX: { west: 97.5, center: 100, east: 102.5 },
    targetGlobalY: { west: -4.25, center: 0, east: 4.25 },
    surveyX: { west: 97.5, center: 100, east: 102.5 },
    surveyY: { west: -4.25, center: centerY, east: 4.25 },
    surveyZ: { west: westZ, center: centerZ, east: eastZ },
  }
}

test("A and B the graphs plot the displayed Center errors and nothing else", () => {
  const table: SettingOutTable = {
    nodes: [settingNode("n0", "P1_End", 20), settingNode("n1", "P1_FSM", 20)],
    notes: [],
    localBlocked: false,
  }
  const sheet = buildErectionSheet({
    ids: ["n0", "n1"],
    labels: ["P1_End", "P1_FSM"],
    stationX: [0.05, 9],
    settingOut: table,
    surveys: [
      survey("n0", "CS100_Pier_Complete", 20.0025, 19.99, 20.008, -0.0015),
      survey("n1", "CS100_Pier_Complete", 19.997, 20.01, 19.995, 0.003),
    ],
  })
  const vertical = model({
    centerErrors: sheet.nodes.map((node) => node.errorZ.center),
    stationX: sheet.nodes.map((node) => node.stationX),
    stageNames: sheet.nodes.map((node) => node.stageName),
    surveyedOn: sheet.nodes.map((node) => node.surveyedOn),
  })
  const lateral = model({
    centerErrors: sheet.nodes.map((node) => node.errorY.center),
    stationX: sheet.nodes.map((node) => node.stationX),
    stageNames: sheet.nodes.map((node) => node.stageName),
    surveyedOn: sheet.nodes.map((node) => node.surveyedOn),
  })
  assert.ok(Math.abs(vertical.runs[0][0].y - 2.5) < 1e-9)
  assert.ok(Math.abs(vertical.runs[0][1].y - -3) < 1e-9)
  assert.ok(Math.abs(lateral.runs[0][0].y - -1.5) < 1e-9)
  assert.ok(Math.abs(lateral.runs[0][1].y - 3) < 1e-9)
  assert.deepEqual(vertical.runs[0].map((point) => point.y), sheet.nodes.map((node) => node.errorZ.center))
  assert.deepEqual(lateral.runs[0].map((point) => point.y), sheet.nodes.map((node) => node.errorY.center))
  const plotted = [...vertical.runs, ...lateral.runs].flat().map((point) => point.y)
  assert.equal(plotted.includes(sheet.nodes[0].errorZ.west), false)
  assert.equal(plotted.includes(sheet.nodes[0].errorZ.east), false)
  assert.equal(plotted.includes(sheet.nodes[0].errorY.west), false)
  assert.equal(plotted.includes(sheet.nodes[0].errorY.east), false)
})

test("C a blank Center cell is omitted while West and East contain numbers", () => {
  const table: SettingOutTable = {
    nodes: [settingNode("n0", "P2-S10", 20)],
    notes: [],
    localBlocked: false,
  }
  const sheet = buildErectionSheet({
    ids: ["n0"],
    labels: ["P2-S10"],
    stationX: [11],
    settingOut: table,
    surveys: [survey("n0", "CS101_PierTable_Complete", null, 19.99, 20.004, null)],
  })
  assert.equal(sheet.nodes[0].errorZ.center, null)
  assert.ok(sheet.nodes[0].errorZ.west != null)
  assert.ok(sheet.nodes[0].errorZ.east != null)
  const graph = model({
    centerErrors: [sheet.nodes[0].errorZ.center],
    stationX: [11],
    stageNames: ["CS101_PierTable_Complete"],
  })
  assert.equal(graph.plottedCount, 0)
  assert.deepEqual(graph.runs, [])
  assert.deepEqual(graph.segments, [])
})

test("D blank cells are omitted and a numerical zero is plotted", () => {
  const values = [null, 5, null, -3, 0]
  const graph = model({
    centerErrors: values,
    stationX: stations.slice(0, 5),
    surveyedOn: ["2026-11-17", "2026-11-17", "", "2026-11-17", "2026-11-17"],
  })
  assert.equal(graph.plottedCount, 3)
  assert.deepEqual(graph.runs.map((run) => run.map((point) => point.y)), [[5], [-3, 0]])
  assert.equal(graph.runs[1].some((point) => point.y === 0), true)
  assert.equal(finiteCenterError(""), null)
  assert.equal(finiteCenterError(undefined), null)
  assert.equal(finiteCenterError(Number.NaN), null)
  assert.equal(finiteCenterError(Number.POSITIVE_INFINITY), null)
  assert.equal(finiteCenterError("0"), null)
  assert.equal(finiteCenterError(0), 0)
  const rejected = model({
    centerErrors: [null, undefined, "", Number.NaN, Number.POSITIVE_INFINITY, "5"],
    stationX: [0, 1, 2, 3, 4, 5],
  })
  assert.equal(rejected.plottedCount, 0)
})

test("E a missing Center value breaks the line", () => {
  const graph = model({
    centerErrors: [null, -3, 0, 4, null, null, 5, 7, 3, null],
    stationX: stations,
  })
  assert.deepEqual(graph.runs.map((run) => run.map((point) => point.y)), [[-3, 0, 4], [5, 7, 3]])
  assert.deepEqual(graph.segments, [
    [1, 2],
    [2, 3],
    [6, 7],
    [7, 8],
  ])
  const isolated = model({ centerErrors: [null, 5, null], stationX: [0.05, 9, 11] })
  assert.equal(isolated.runs.length, 1)
  assert.equal(isolated.runs[0].length, 1)
  assert.deepEqual(isolated.segments, [])
})

test("F each graph has its own symmetric vertical scale including ±20 mm", () => {
  const vertical = model({
    centerErrors: [18, -4, null],
    surveyedOn: ["2026-11-17", "2026-11-17", ""],
  })
  const lateral = model({
    centerErrors: [4, -1, null],
    surveyedOn: ["2026-11-17", "2026-11-17", ""],
  })
  const wide = model({
    centerErrors: [35, null],
    surveyedOn: ["2026-11-17", ""],
  })
  const empty = model({ centerErrors: [null, null], surveyedOn: ["", ""] })
  assert.equal(vertical.yRange.min, -vertical.yRange.max)
  assert.equal(lateral.yRange.min, -lateral.yRange.max)
  assert.ok(empty.yRange.max >= 20)
  assert.equal(empty.yRange.min, -empty.yRange.max)
  assert.ok(vertical.yRange.max >= 20)
  assert.ok(lateral.yRange.max >= 20)
  assert.ok(wide.yRange.max > 20)
  assert.notEqual(vertical.yRange.max, wide.yRange.max)
  assert.deepEqual(vertical.xRange, lateral.xRange)
})

test("G intermediate piers use the approved BCM stations", () => {
  const graph = model({ centerErrors: [null, null, null], bcmLength: 250 })
  assert.deepEqual(graph.piers.map((pier) => pier.name), ["P685", "P686"])
  assert.equal(graph.piers[0].x, 60)
  assert.equal(graph.piers[1].x, 150)
  assert.notEqual(graph.piers[1].x - graph.piers[0].x, graph.piers[0].x)
  const reversed = model({
    centerErrors: [null],
    direction: -1,
    pierRows: [
      { name: "P687", station: 1250 },
      { name: "P686", station: 1150 },
      { name: "P685", station: 1060 },
      { name: "P684", station: 1000 },
    ],
    bcmLength: 250,
  })
  assert.deepEqual(reversed.piers.map((pier) => pier.name), ["P686", "P685"])
  assert.equal(reversed.piers[0].x, 100)
  assert.equal(reversed.piers[1].x, 190)
  const other = model({
    centerErrors: [null],
    pierRows: [
      { name: "P1", station: 10 },
      { name: "P2", station: 40 },
      { name: "P3", station: 90 },
      { name: "P4", station: 120 },
    ],
    bcmLength: 110,
  })
  assert.deepEqual(other.piers.map((pier) => [pier.name, pier.x]), [["P2", 30], ["P3", 80]])
  assert.notDeepEqual(other.piers, graph.piers)
})

test("H plotted X coordinates are the node stations", () => {
  const x = [0.05, 9, 11, 15.4]
  const graph = model({ centerErrors: [-2.5, 3, 5, null], stationX: x })
  assert.deepEqual(graph.runs[0].map((point) => point.x), [0.05, 9, 11])
  assert.notDeepEqual(graph.runs[0].map((point) => point.x), [0, 1, 2])
  const gaps = [9 - 0.05, 11 - 9]
  assert.notEqual(gaps[0], gaps[1])
})

test("I only a submitted sheet record is plotted", () => {
  const table: SettingOutTable = {
    nodes: [settingNode("n0", "P2", 20), settingNode("n1", "P3", 20)],
    notes: [],
    localBlocked: false,
  }
  const submitted = survey("n0", "CS100_Pier_Complete", 19.995, 19.99, 20.004, 0)
  const sheet = buildErectionSheet({
    ids: ["n0", "n1"],
    labels: ["P2", "P3"],
    stationX: [60, 160],
    settingOut: table,
    surveys: [submitted],
  })
  const graph = model({
    labels: sheet.nodes.map((node) => node.label),
    centerErrors: sheet.nodes.map((node) => node.errorZ.center),
    stationX: sheet.nodes.map((node) => node.stationX),
    stageNames: sheet.nodes.map((node) => node.stageName),
    surveyedOn: sheet.nodes.map((node) => node.surveyedOn),
  })
  assert.equal(sheet.nodes[1].errorZ.center, null)
  assert.equal(graph.plottedCount, 1)
  assert.equal(graph.runs[0][0].label, "P2")
  assert.ok(Math.abs(graph.runs[0][0].y - -5) < 1e-9)
  assert.equal(graph.runs.some((run) => run.some((point) => point.label === "P3")), false)
})

test("J the corner name follows the records displayed in the table", () => {
  const one = model({
    centerErrors: [-5.25, 1],
    stageNames: ["CS101_PierTable_Complete", "CS101_PierTable_Complete"],
    surveyedOn: ["2026-11-17", ""],
    stationX: [78.2, 100],
  })
  assert.equal(one.stageTitle, "CS101_PierTable_Complete")
  assert.equal(
    erectionErrorTooltip(one.runs[0][0], "Vertical Error"),
    ["Node: P1_End", "X: 78.200 m", "Control Point: Center", "Vertical Error: -5.250 mm", "Stage: CS101_PierTable_Complete", "Survey Date: 2026-11-17"].join("\n"),
  )
  assert.equal(one.runs[0].length, 2)
  const mixed = model({
    centerErrors: [1, 2],
    stageNames: ["CS100_Pier_Complete", "CS101_PierTable_Complete"],
  })
  assert.equal(mixed.stageTitle, "Mixed stages")
  assert.equal(mixed.runs[0][0].stageName, "CS100_Pier_Complete")
  assert.equal(mixed.runs[0][1].stageName, "CS101_PierTable_Complete")
  const selected = model({ centerErrors: [4], stageNames: ["CS3012_Seg01S_Active"] })
  assert.equal(selected.stageTitle, "CS3012_Seg01S_Active")
  assert.equal(selected.runs[0][0].y, 4)
  assert.notEqual(selected.runs[0][0].y, one.runs[0][0].y)
})

test("K two projects and BCM groups keep separate graphs", () => {
  const first = model({ centerErrors: [1, -2], bcmLength: 250 })
  const second = model({
    centerErrors: [8, null, -6],
    stationX: [0, 40, 90],
    pierRows: [
      { name: "A", station: 0 },
      { name: "B", station: 40 },
      { name: "C", station: 70 },
      { name: "D", station: 90 },
    ],
    bcmLength: 90,
    stageNames: ["Stage B", "Stage B", "Stage B"],
  })
  assert.notDeepEqual(first.runs[0].map((point) => point.y), second.runs.flat().map((point) => point.y))
  assert.notDeepEqual(first.piers.map((pier) => pier.name), second.piers.map((pier) => pier.name))
  assert.notDeepEqual(first.xRange, second.xRange)
  assert.equal(first.stageTitle, "CS100_Pier_Complete")
  assert.equal(second.stageTitle, "Stage B")
})

test("L drawing the graphs does not change the sheet or its records", () => {
  const source = readFileSync("src/lib/erection-error-graph.ts", "utf8")
  const panel = readFileSync("src/components/geometry/ErectionSheetPanel.tsx", "utf8")
  assert.equal(source.includes("erectionErrorMm"), false)
  assert.match(panel, /graphContext/)
  assert.match(panel, /node\.errorZ/)
  const verticalTitle = panel.indexOf("Vertical Alignment")
  const lateralTitle = panel.indexOf("Lateral Alignment")
  const tableEnd = panel.indexOf("</table>")
  assert.ok(tableEnd > 0 && verticalTitle > tableEnd && lateralTitle > verticalTitle)

  const table: SettingOutTable = {
    nodes: [settingNode("n0", "P2", 20)],
    notes: [],
    localBlocked: false,
  }
  const records = [survey("n0", "CS100_Pier_Complete", 19.995, 19.99, 20.004, 0)]
  const beforeRecords = JSON.stringify(records)
  const beforeTable = JSON.stringify(table)
  const sheet = buildErectionSheet({
    ids: ["n0"],
    labels: ["P2"],
    stationX: [60],
    settingOut: table,
    surveys: records,
  })
  const beforeErrors = JSON.stringify(sheet.nodes.map((node) => [node.errorZ, node.errorY, node.stationX, node.stageName]))
  model({
    centerErrors: sheet.nodes.map((node) => node.errorZ.center),
    stationX: sheet.nodes.map((node) => node.stationX),
    stageNames: sheet.nodes.map((node) => node.stageName),
    surveyedOn: sheet.nodes.map((node) => node.surveyedOn),
  })
  assert.equal(JSON.stringify(records), beforeRecords)
  assert.equal(JSON.stringify(table), beforeTable)
  assert.equal(JSON.stringify(sheet.nodes.map((node) => [node.errorZ, node.errorY, node.stationX, node.stageName])), beforeErrors)
})

test("N historical surveys plot as markers while tolerance uses latest per-node center", () => {
  const table: SettingOutTable = {
    nodes: [settingNode("n0", "P2-S00", 20), settingNode("n1", "P2-M00", 20)],
    notes: [],
    localBlocked: false,
    localXBlocked: false,
  }
  const context: ErectionGraphContext = {
    ids: ["n0", "n1"],
    labels: ["P2-S00", "P2-M00"],
    stationX: [55, 65],
    settingOut: table,
    records: [
      { ...survey("n0", "Stage_Old", 19.99, 19.99, 19.99, 0), surveyedOn: "2026-11-10" },
      { ...survey("n0", "Stage_New", 19.995, 19.99, 20.01, 0), surveyedOn: "2026-11-18" },
      { ...survey("n1", "Stage_New", 19.992, 19.992, 19.992, 0.001), surveyedOn: "2026-11-18" },
    ],
    piers: [{ name: "P2", station: 50 }, { name: "P3", station: 170 }],
    direction: 1,
    bcmLength: 120,
  }
  const vertical = erectionAlignmentGraphModel(context, "vertical")
  assert.equal(vertical.plottedCount, 3)
  assert.ok(vertical.runs.length >= 1)
  assert.equal(vertical.markers.length, 3)
  assert.ok(vertical.markers.some((point) => point.stageName === "Stage_Old"))
  assert.equal(vertical.runs.flat().filter((point) => point.label === "P2-S00").length, 1)
  assert.equal(vertical.runs.flat().find((point) => point.label === "P2-S00")?.stageName, "Stage_New")
  const lateral = erectionAlignmentGraphModel(context, "lateral")
  assert.equal(lateral.plottedCount, 3)
  const values = erectionLatestSurveyToleranceValues(context, "vertical")
  assert.ok(values.length >= 2)
  assert.equal(erectionLatestSurveyToleranceAssessment(context, "vertical").state, "within")
  assert.equal(erectionLatestSurveyToleranceAssessment(context, "lateral").state, "within")
})

test("M pier reference zeros plot and missing surveys stay omitted", () => {
  assert.equal(erectionGraphPlottableCenter(0, "2026-11-17"), 0)
  assert.equal(erectionGraphPlottableCenter(0, ""), null)
  assert.equal(erectionGraphPlottableCenter(null, "2026-11-17"), null)
  const context: ErectionGraphContext = {
    ids: ["n-ref", "n1"],
    labels: ["P685", "P2"],
    stationX: [60, 72],
    settingOut: {
      nodes: [settingNode("n-ref", "P685", 20), settingNode("n1", "P2", 20)],
      notes: [],
      localBlocked: false,
      localXBlocked: false,
    },
    records: [
      { ...survey("n-ref", "Stage", 20, 20, 20, 0), nodeId: "n-ref", surveyedOn: "2026-11-17" },
      { ...survey("n1", "Stage", 19.996, 19.99, 20.01, 0), nodeId: "n1", surveyedOn: "2026-11-17" },
    ],
    referenceNodeIds: ["n-ref"],
    piers: [{ name: "P685", station: 1000 }, { name: "P686", station: 1200 }],
    direction: 1,
    bcmLength: 220,
  }
  const graph = erectionAlignmentGraphModel(context, "vertical")
  assert.equal(graph.plottedCount, 2)
  assert.equal(graph.markers.some((point) => point.y === 0), true)
  assert.ok(Math.abs((graph.runs[0].find((point) => point.label === "P2")?.y || 0) - -4) < 1e-9)
  const within = erectionToleranceAssessmentForPanel([4, -20, 20])
  assert.equal(within.state, "within")
  const exceeds = erectionToleranceAssessmentForPanel([20.1])
  assert.equal(exceeds.state, "exceeds")
  assert.match(exceeds.text, /correction required/)
  const none = erectionToleranceAssessmentForPanel([null])
  assert.equal(none.state, "none")
  assert.equal(none.text, "No submitted survey data available")
  const emptyContext: ErectionGraphContext = {
    ids: ["n0"],
    labels: ["P2"],
    stationX: [60],
    settingOut: { nodes: [settingNode("n0", "P2", 20)], notes: [], localBlocked: false, localXBlocked: false },
    records: [],
    piers: [],
    direction: 1,
    bcmLength: 100,
  }
  assert.equal(erectionLatestSurveyToleranceAssessment(emptyContext, "vertical").state, "none")
})

test("O cantilever lines join through pier reference without crossing the pier gap in X", () => {
  const table: SettingOutTable = {
    nodes: [
      settingNode("p685", "P685", 20),
      settingNode("s01", "P2-S01", 20),
      settingNode("s02", "P2-S02", 20),
    ],
    notes: [],
    localBlocked: false,
    localXBlocked: false,
  }
  const context: ErectionGraphContext = {
    ids: ["p685", "s01", "s02"],
    labels: ["P685", "P2-S01", "P2-S02"],
    stationX: [60, 55, 65],
    settingOut: table,
    records: [
      { ...survey("p685", "Pier", 20, 20, 20, 0), nodeId: "p685" },
      { ...survey("s01", "Cast", 19.996, 19.996, 19.996, 0), nodeId: "s01" },
      { ...survey("s02", "Cast", 19.992, 19.992, 19.992, 0), nodeId: "s02" },
    ],
    referenceNodeIds: ["p685"],
    piers: [
      { name: "P684", station: 1000 },
      { name: "P685", station: 1060 },
      { name: "P686", station: 1150 },
      { name: "P687", station: 1250 },
    ],
    direction: 1,
    bcmLength: 220,
  }
  const vertical = erectionAlignmentGraphModel(context, "vertical")
  assert.equal(vertical.plottedCount, 3)
  assert.equal(vertical.markers.filter((point) => point.label === "P685").length, 1)
  const labels = (run: { label: string }[]) => run.map((point) => point.label).join(",")
  const joinedP685 = vertical.runs.some((run) => run.length >= 2 && run[0].label === "P685" && labels(run).includes("P2-S01"))
  const joinedS02 = vertical.runs.some((run) => run.length >= 2 && labels(run) === "P685,P2-S02")
  assert.equal(joinedP685, true)
  assert.equal(joinedS02, true)
})
