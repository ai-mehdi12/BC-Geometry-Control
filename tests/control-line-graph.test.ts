import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { methodBDeflectionReference } from "../src/lib/construction-deflection"
import { buildControlLineTable } from "../src/lib/control-line"
import {
  axisScale,
  buildControlLineSeries,
  controlLineGraphModel,
  controlLineSegments,
  controlLineTooltipText,
  controlLineXRange,
  controlLineYRange,
  formatStageGraphTitle,
  graphPlotBox,
  intermediatePierMarks,
  resolveStageIndex,
} from "../src/lib/control-line-graph"
import { groupEndGap, layoutMethodB } from "../src/lib/geometry/method-b"
import { applyProject, applySaved, freshState, picture, type AppState } from "../src/lib/model"

function approvedFromFixture(): AppState {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/data/project.json")
  const loaded = applySaved(JSON.parse(fs.readFileSync(file, "utf8")), freshState())
  assert.ok(loaded)
  const applied = applyProject(loaded, loaded)
  assert.equal(applied.ok, true)
  return applied.state
}

function framePiers(state: AppState, index: number) {
  const view = picture({ ...state, segment: { ...state.segment, group: index } })
  return {
    view,
    piers: (view.frame.piers as { name?: string; station?: number }[]).map((pier) => ({
      name: String(pier.name || ""),
      station: Number(pier.station) || 0,
    })),
  }
}

const labels = ["S01", "S02", "S03", "S04", "S05", "S06", "S07"]
const localX = [0.05, 2.473, 4.973, 7.473, 9.973, 12.473, 14.973]

test("A the graph reads the control-line values of the selected stage", () => {
  const stages = [
    { name: "Stage 1", controlLines: [0, 3, 7, 10] },
    { name: "Stage 2", controlLines: [0, 1, 4, 6] },
    { name: "Stage 3", controlLines: [0, -1, 0, 3] },
  ]
  const names = ["S01", "S02", "S03", "S04"]
  const x = [0.05, 2.473, 4.973, 7.473]
  for (const stage of stages) {
    const model = controlLineGraphModel({
      labels: names,
      localX: x,
      nodeNumbers: [1, 2, 3, 4],
      stages,
      selectedName: stage.name,
      allStagesY: false,
      piers: [],
      direction: 1,
      bcmLength: 110.7,
    })
    assert.equal(model.stageName, stage.name)
    assert.deepEqual(model.series.runs[0].map((point) => point.y), stage.controlLines)
  }
})

test("B blank control-line cells are omitted and zero is plotted", () => {
  const values = [null, null, -5, 0, 6, 10, null]
  const series = buildControlLineSeries({ labels, localX, values })
  assert.equal(series.plottedCount, 4)
  assert.equal(series.runs.length, 1)
  assert.deepEqual(series.runs[0].map((point) => point.y), [-5, 0, 6, 10])
  assert.deepEqual(series.runs[0].map((point) => point.label), ["S03", "S04", "S05", "S06"])
  assert.equal(series.runs.flat().some((point) => point.y == null), false)
})

test("C a blank cell splits the profile into separate regions", () => {
  const x = [0, 10, 20, 30, 40, 100, 110, 120, 130, 140]
  const values = [null, 2, 4, 6, null, null, -3, -1, 2, null]
  const series = buildControlLineSeries({
    labels: x.map((_, index) => `N${index}`),
    localX: x,
    values,
  })
  assert.equal(series.runs.length, 2)
  assert.deepEqual(series.runs[0].map((point) => point.y), [2, 4, 6])
  assert.deepEqual(series.runs[1].map((point) => point.y), [-3, -1, 2])
  assert.deepEqual(series.runs[0].map((point) => point.x), [10, 20, 30])
  assert.deepEqual(series.runs[1].map((point) => point.x), [110, 120, 130])
  const segments = controlLineSegments(series.runs)
  assert.deepEqual(segments, [
    [1, 2],
    [2, 3],
    [6, 7],
    [7, 8],
  ])
  for (const [from, to] of segments) assert.equal(to - from, 1)
})

test("D plotted X positions keep the Method B spacing", () => {
  const x = [0.05, 2.473, 4.973, 7.473]
  const series = buildControlLineSeries({
    labels: ["S01", "S02", "S03", "S04"],
    localX: x,
    values: [1, 2, 3, 4],
  })
  assert.deepEqual(series.runs[0].map((point) => point.x), x)
  assert.notEqual(series.runs[0][1].x, 1)
  const range = controlLineXRange(x, [], 110.7)
  const pixels = x.map((value) => axisScale(value, range.min, range.max, 1000))
  const firstGap = x[1] - x[0]
  const secondGap = x[2] - x[1]
  assert.ok(Math.abs((pixels[1] - pixels[0]) / firstGap - (pixels[2] - pixels[1]) / secondGap) < 1e-9)
  assert.ok(range.min <= 0)
  assert.ok(range.max >= 110.7)
})

test("E intermediate pier lines follow the selected BCM", () => {
  const base = approvedFromFixture()
  const expected = [
    ["P1171", "P1172"],
    ["P1172", "P1173"],
  ]
  expected.forEach((names, index) => {
    const frame = framePiers(base, index)
    const laid = layoutMethodB({
      piers: frame.piers,
      gap: groupEndGap(frame.view.group),
      segments: frame.view.segments,
    })
    const marks = intermediatePierMarks(frame.piers, laid.direction)
    assert.deepEqual(marks.map((mark) => mark.name), names)
    assert.deepEqual(frame.piers.slice(1, -1).map((pier) => pier.name), names)
    marks.forEach((mark, pierIndex) => {
      const pier = frame.piers[pierIndex + 1]
      assert.equal(mark.x, laid.direction * (pier.station - frame.piers[0].station))
      assert.ok(mark.x > 10)
    })
  })
  const reversed = intermediatePierMarks(
    [
      { name: "P1170", station: 100 },
      { name: "P1171", station: 70 },
      { name: "P1172", station: 40 },
      { name: "P1173", station: 10 },
    ],
    -1,
  )
  assert.deepEqual(reversed.map((mark) => mark.name), ["P1171", "P1172"])
  assert.equal(reversed[0].x, 30)
  assert.equal(reversed[1].x, 60)
})

test("F each BCM graph uses that BCM control line", () => {
  const base = approvedFromFixture()
  const tables = [0, 1].map((index) => {
    const reference = methodBDeflectionReference(base, index)
    const camber = index === 0 ? 5 : 8
    const deflection = index === 0 ? -2 : -4
    return buildControlLineTable({
      labels: reference.labels,
      ids: reference.ids,
      localX: reference.localX,
      elevations: reference.elevations,
      nodeNumbers: reference.labels.map((_, column) => 100 + column),
      stages: [{ name: "Stage 1", deflections: reference.labels.map(() => deflection) }],
      draftGroup: { nodes: reference.ids.map((id) => ({ id, camber })) },
      approvedGroup: { nodes: reference.ids.map((id) => ({ id, camber })) },
    })
  })
  const models = tables.map((table) =>
    controlLineGraphModel({
      labels: table.labels,
      localX: table.localX,
      nodeNumbers: table.nodeNumbers,
      stages: table.stages,
      selectedName: "Stage 1",
      allStagesY: false,
      piers: [],
      direction: 1,
      bcmLength: table.localX.at(-1) || 0,
    }),
  )
  assert.deepEqual(models[0].series.runs[0].map((point) => point.y), tables[0].stages[0].controlLines)
  assert.deepEqual(models[1].series.runs[0].map((point) => point.y), tables[1].stages[0].controlLines)
  assert.equal(models[0].series.runs[0][0].y, 3)
  assert.equal(models[1].series.runs[0][0].y, 4)
  assert.notDeepEqual(
    models[0].series.runs[0].map((point) => point.y),
    models[1].series.runs[0].map((point) => point.y),
  )
})

test("G the stage selector follows the stages and drops a missing selection", () => {
  assert.equal(resolveStageIndex(["Stage 1", "Stage 2", "Stage 3"], "Stage 2", 1), 1)
  assert.equal(resolveStageIndex(["Stage 1", "Stage 2", "Stage 3", "Stage 4"], "Stage 3", 2), 2)
  assert.equal(resolveStageIndex(["Stage 1", "Stage 2"], "Stage 3", 2), 0)
  assert.equal(resolveStageIndex([], "Stage 1", 0), -1)
  const model = controlLineGraphModel({
    labels: ["S01"],
    localX: [0],
    stages: [{ name: "Stage 4", controlLines: [2] }],
    selectedName: "Stage 3",
    selectedIndex: 2,
    allStagesY: false,
    piers: [],
    direction: 1,
    bcmLength: 1,
  })
  assert.equal(model.stageName, "Stage 4")
  assert.equal(model.series.runs[0][0].y, 2)
})

test("H building the graph leaves the engineering values unchanged", () => {
  const base = approvedFromFixture()
  const beforeSegment = JSON.stringify(base.segment)
  const beforeDeflection = JSON.stringify(base.constructionDeflection)
  const beforeControl = JSON.stringify(base.controlLine)
  const reference = methodBDeflectionReference(base, 0)
  const beforeX = reference.localX.slice()
  const table = buildControlLineTable({
    labels: reference.labels,
    ids: reference.ids,
    localX: reference.localX,
    elevations: reference.elevations,
    nodeNumbers: reference.labels.map(() => null),
    stages: [{ name: "Stage 1", deflections: reference.labels.map((_, index) => (index === 1 ? 0 : null)) }],
    draftGroup: { nodes: reference.ids.map((id) => ({ id, camber: 4 })) },
    approvedGroup: { nodes: reference.ids.map((id) => ({ id, camber: 4 })) },
  })
  const lines = table.stages.map((stage) => stage.controlLines.slice())
  Object.freeze(table.stages[0].controlLines)
  const frame = framePiers(base, 0)
  const model = controlLineGraphModel({
    labels: table.labels,
    localX: table.localX,
    nodeNumbers: table.nodeNumbers,
    stages: table.stages,
    selectedName: "Stage 1",
    allStagesY: false,
    piers: frame.piers,
    direction: 1,
    bcmLength: 110,
  })
  assert.equal(JSON.stringify(base.segment), beforeSegment)
  assert.equal(JSON.stringify(base.constructionDeflection), beforeDeflection)
  assert.equal(JSON.stringify(base.controlLine), beforeControl)
  assert.deepEqual(methodBDeflectionReference(base, 0).localX, beforeX)
  assert.deepEqual(table.stages.map((stage) => stage.controlLines), lines)
  assert.equal(model.series.runs[0][0].y, 4)
  assert.equal(model.series.plottedCount, 1)
})

function assertSymmetric(range: { min: number; max: number }, expectedLimit?: number) {
  assert.equal(range.min, -range.max)
  assert.ok(range.max > 0)
  if (expectedLimit != null) {
    assert.equal(range.min, -expectedLimit)
    assert.equal(range.max, expectedLimit)
  }
}

test("A symmetric Y limits for positive control-line values", () => {
  assertSymmetric(controlLineYRange([3, 8, 15, 23]), 25)
})

test("B symmetric Y limits for negative control-line values", () => {
  assertSymmetric(controlLineYRange([-4, -12, -18, -37]), 40)
})

test("C symmetric Y limits for mixed control-line values", () => {
  assertSymmetric(controlLineYRange([-46, -10, 0, 15, 28]), 50)
})

test("D symmetric Y limits ignore missing values", () => {
  assertSymmetric(controlLineYRange([null, 5, 12, null, -8], undefined))
  assert.equal(controlLineYRange([null, 5, 12, null, -8]).max, 15)
  assert.equal(controlLineYRange([null, null, null]).min, -10)
  assert.equal(controlLineYRange([null, null, null]).max, 10)
  assert.equal(controlLineYRange([0, 0]).min, -10)
})

test("E stage selection updates symmetric limits and the graph title", () => {
  const stages = [
    { name: "Stage 1", controlLines: [3, 8, 15, 23] },
    { name: "Stage 2", controlLines: [-46, -10, 0, 15, 28] },
  ]
  const first = controlLineGraphModel({
    labels: ["S01", "S02", "S03", "S04", "S05"],
    localX: [0, 1, 2, 3, 4],
    stages,
    selectedName: "Stage 1",
    allStagesY: false,
    piers: [],
    direction: 1,
    bcmLength: 4,
  })
  const second = controlLineGraphModel({
    labels: ["S01", "S02", "S03", "S04", "S05"],
    localX: [0, 1, 2, 3, 4],
    stages,
    selectedName: "Stage 2",
    allStagesY: false,
    piers: [],
    direction: 1,
    bcmLength: 4,
  })
  assertSymmetric(first.yRange, 25)
  assertSymmetric(second.yRange, 50)
  assert.equal(formatStageGraphTitle(first.stageName), "Stage 1")
  assert.equal(formatStageGraphTitle(second.stageName), "Stage 2")
  const zeroY = graphPlotBox(400, 300)
  const center =
    zeroY.margin.top +
    ((first.yRange.max - 0) / (first.yRange.max - first.yRange.min)) * (zeroY.plotHeight || 1)
  const mid = zeroY.margin.top + (zeroY.plotHeight || 1) / 2
  assert.ok(Math.abs(center - mid) < 1)
})

test("F the All stages button keeps symmetric Y limits", () => {
  const stages = [
    { name: "Stage 1", controlLines: [3, 8, 15, 23] },
    { name: "Stage 2", controlLines: [-46, -10, 0, 15, 28] },
  ]
  const selected = controlLineGraphModel({
    labels: ["S01", "S02", "S03", "S04", "S05"],
    localX: [0, 1, 2, 3, 4],
    stages,
    selectedName: "Stage 1",
    allStagesY: false,
    piers: [],
    direction: 1,
    bcmLength: 4,
  })
  const combined = controlLineGraphModel({
    labels: ["S01", "S02", "S03", "S04", "S05"],
    localX: [0, 1, 2, 3, 4],
    stages,
    selectedName: "Stage 1",
    allStagesY: true,
    piers: [],
    direction: 1,
    bcmLength: 4,
  })
  assertSymmetric(selected.yRange, 25)
  assertSymmetric(combined.yRange, 50)
  assert.ok(combined.yRange.max >= selected.yRange.max)
})

test("I the plot area grows with the graph size", () => {
  const narrow = graphPlotBox(320, 220)
  const wide = graphPlotBox(1280, 640)
  assert.ok(narrow.plotWidth > 0)
  assert.ok(narrow.plotHeight > 0)
  assert.ok(wide.plotWidth > narrow.plotWidth)
  assert.ok(wide.plotHeight > narrow.plotHeight)
  const yRangeWide = controlLineYRange([1, 2, 40, null])
  assertSymmetric(yRangeWide)
  assert.ok(yRangeWide.max >= 40)
  assertSymmetric(controlLineYRange([1, 2]))
  assert.equal(controlLineTooltipText({ label: "S15", nodeNumber: 125, x: 37.723, y: 12.35 }, "Stage 4"), [
    "Node: S15",
    "Node Number: 125",
    "X: 37.723 m",
    "Stage: Stage 4",
    "Control Line: +12.350 mm",
  ].join("\n"))
  assert.equal(controlLineTooltipText({ label: "S04", nodeNumber: null, x: 7.473, y: 0 }, "Stage 1").includes("Node Number"), false)
  assert.match(controlLineTooltipText({ label: "S04", nodeNumber: null, x: 7.473, y: 0 }, "Stage 1"), /Control Line: 0\.000 mm/)
})
