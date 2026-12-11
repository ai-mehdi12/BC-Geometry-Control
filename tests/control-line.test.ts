import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import {
  applyConstructionDeflection,
  methodBDeflectionReference,
  parseClipboardGrid,
  readDeflectionMm,
  setDeflectionGroup,
} from "../src/lib/construction-deflection"
import {
  approvedStageControlLine,
  buildControlLineTable,
  camberApprovalMessage,
  controlLineMm,
  controlLineRowOrder,
  pasteCamberRow,
  reconcileCamber,
  stageControlLine,
  surveyStageForNode,
  withControlLineGroup,
  withControlLineSurveyStage,
} from "../src/lib/control-line"
import { applyControlLine, applyProject, applySaved, applySegment, approvedPayload, freshState, picture, type AppState, type SegmentRow } from "../src/lib/model"

function approvedFromFixture(): AppState {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/data/project.json")
  const loaded = applySaved(JSON.parse(fs.readFileSync(file, "utf8")), freshState())
  assert.ok(loaded)
  const applied = applyProject(loaded, loaded)
  assert.equal(applied.ok, true)
  return applied.state
}

function atGroup(state: AppState, index: number) {
  return picture({ ...state, segment: { ...state.segment, group: index } })
}

function withBcm(state: AppState, index: number, patch: { endGap?: number | null; finalLabel?: string; segments?: SegmentRow[] }) {
  const view = atGroup(state, index)
  return {
    ...state,
    segment: {
      ...state.segment,
      group: index,
      byGroup: {
        ...state.segment.byGroup,
        [view.key]: {
          edited: true,
          selected: 0,
          segments: (patch.segments || view.segments).map((segment) => ({ ...segment })),
          endGap: patch.endGap === undefined ? view.group.endGap : patch.endGap,
          finalLabel: patch.finalLabel === undefined ? view.group.finalLabel : patch.finalLabel,
        },
      },
    },
  }
}

test("A control line rows follow the specified order", () => {
  assert.deepEqual(controlLineRowOrder(["Stage 1", "Stage 2", "Stage 3"]), [
    "Segment Label",
    "X (m)",
    "Theoretical Elevation (m)",
    "Camber (mm)",
    "Node Number",
    "Stage 1",
    "Stage 2",
    "Stage 3",
  ])
})

test("B control line equals deflection plus camber", () => {
  const camber = [0, 5, 12, 18]
  const stages = [
    [0, -2, -5, -8],
    [0, -4, -8, -12],
    [0, -6, -12, -15],
  ]
  assert.deepEqual(stageControlLine(stages[0], camber), [0, 3, 7, 10])
  assert.deepEqual(stageControlLine(stages[1], camber), [0, 1, 4, 6])
  assert.deepEqual(stageControlLine(stages[2], camber), [0, -1, 0, 3])
  assert.equal(controlLineMm(4, 1.5), 5.5)
  assert.equal(controlLineMm(-2, -3), -5)
  assert.equal(controlLineMm(0, 0), 0)
  assert.equal(controlLineMm(0, -2.5), -2.5)
})

test("C every construction stage gets a control-line row", () => {
  const names = ["Stage 1", "Stage 2", "Stage 3", "Stage 4"]
  const rows = controlLineRowOrder(names)
  assert.equal(rows.at(-1), "Stage 4")
  assert.deepEqual(rows.slice(-4), names)
  const table = buildControlLineTable({
    labels: ["S01", "S02"],
    ids: ["bcm#0", "bcm#final"],
    localX: [0, 10],
    elevations: [1, 2],
    nodeNumbers: [11, 12],
    stages: names.map((name, index) => ({ name, deflections: [index, index + 1] })),
    draftGroup: { nodes: [{ id: "bcm#0", camber: 2 }, { id: "bcm#final", camber: -1 }] },
    approvedGroup: { nodes: [{ id: "bcm#0", camber: 2 }, { id: "bcm#final", camber: -1 }] },
  })
  assert.deepEqual(table.rows, rows)
  assert.deepEqual(table.stages[3].controlLines, [3 + 2, 4 + -1])
})

test("D each BCM keeps its own camber", () => {
  const base = approvedFromFixture()
  const keys = [0, 1, 2].map((index) => methodBDeflectionReference(base, index).bcmKey)
  assert.equal(new Set(keys).size, 3)
  const values = [
    [0, 5, 12],
    [0, 8, 16],
    [0, 1, -2],
  ]
  let draft = base
  keys.forEach((key, index) => {
    const ids = methodBDeflectionReference(base, index).ids
    draft = withControlLineGroup(
      { ...draft, controlLine: { ...draft.controlLine, group: index } },
      key,
      index,
      ids,
      ids.map((_, column) => values[index][column] ?? 0),
    )
  })
  const applied = applyControlLine(draft, base)
  assert.equal(applied.ok, true)
  keys.forEach((key, index) => {
    const ids = methodBDeflectionReference(applied.state, index).ids
    const aligned = reconcileCamber(applied.state.controlLine.byGroup[key], ids)
    assert.equal(aligned.cambers[0], values[index][0])
    assert.equal(aligned.cambers[1], values[index][1])
    assert.equal(aligned.cambers[2], values[index][2])
  })
  assert.notDeepEqual(
    reconcileCamber(applied.state.controlLine.byGroup[keys[0]], methodBDeflectionReference(applied.state, 0).ids).cambers.slice(0, 3),
    reconcileCamber(applied.state.controlLine.byGroup[keys[1]], methodBDeflectionReference(applied.state, 1).ids).cambers.slice(0, 3),
  )
})

test("E unapplied camber does not replace the approved camber", () => {
  const base = approvedFromFixture()
  const reference = methodBDeflectionReference(base, 0)
  const approved = applyControlLine(
    withControlLineGroup(base, reference.bcmKey, 0, reference.ids, reference.ids.map(() => 1)),
    base,
  )
  assert.equal(approved.ok, true)
  const draft = withControlLineGroup(approved.state, reference.bcmKey, 0, reference.ids, reference.ids.map((_, index) => (index === 1 ? 9 : 1)))
  assert.equal(approved.state.controlLine.byGroup[reference.bcmKey].nodes[1].camber, 1)
  assert.equal(draft.controlLine.byGroup[reference.bcmKey].nodes[1].camber, 9)
  const saved = applyControlLine(draft, approved.state)
  assert.equal(saved.ok, true)
  assert.equal(saved.state.controlLine.byGroup[reference.bcmKey].nodes[1].camber, 9)
  assert.equal(approved.state.controlLine.byGroup[reference.bcmKey].nodes[1].camber, 1)
})

test("F an Excel camber row pastes across nodes and leaves other rows alone", () => {
  const labels = ["S01", "S02", "S03", "S04", "END"]
  const localX = [0.05, 2.473, 4.973, 7.473, 110.7]
  const grid = parseClipboardGrid("0\t5.5\t-3\t\t12.25\n99\t1")
  const cells = grid[0].map((cell) => readDeflectionMm(cell))
  const cambers = pasteCamberRow([0, 0, 0, 0, 0], 0, cells)
  assert.deepEqual(cambers, [0, 5.5, -3, null, 12.25])
  assert.deepEqual(localX, [0.05, 2.473, 4.973, 7.473, 110.7])
  assert.deepEqual(labels, ["S01", "S02", "S03", "S04", "END"])
  assert.equal(grid.length, 2)
  assert.deepEqual(pasteCamberRow(cambers, 0, grid[0].map((cell) => readDeflectionMm(cell))), cambers)
})

test("G control line geometry and node numbers come from approved data", () => {
  const base = approvedFromFixture()
  const prepared = applySegment(withBcm(base, 0, { endGap: 0.05, finalLabel: "END-P1173" }), base)
  assert.equal(prepared.ok, true)
  const reference = methodBDeflectionReference(prepared.state, 0)
  assert.equal(reference.labels.at(-1), "END-P1173")
  const entered = setDeflectionGroup(
    prepared.state,
    {
      nodes: reference.labels.map((label, index) => ({ id: reference.ids[index], label, nodeNumber: 700 + index })),
      stages: [{ name: "Stage 1", deflections: reference.labels.map((_, index) => (index === 0 ? 0 : -2)) }],
    },
    reference.labels,
    reference.ids,
    reference.legacyFinalLabel,
  )
  const saved = applyConstructionDeflection(entered, prepared.state)
  assert.equal(saved.ok, true)
  const approved = applyControlLine(
    withControlLineGroup(saved.state, reference.bcmKey, 0, reference.ids, reference.ids.map((_, index) => (index === 0 ? 0 : 5))),
    saved.state,
  )
  assert.equal(approved.ok, true)
  const again = methodBDeflectionReference(approved.state, 0)
  const deflection = approved.state.constructionDeflection.byGroup["0"]
  const table = buildControlLineTable({
    labels: again.labels,
    ids: again.ids,
    localX: again.localX,
    elevations: again.elevations,
    nodeNumbers: deflection?.nodes.slice(0, again.labels.length).map((node) => node.nodeNumber) || [],
    stages: (deflection?.stages || []).map((stage) => ({ name: stage.name, deflections: stage.deflections })),
    draftGroup: approved.state.controlLine.byGroup[again.bcmKey],
    approvedGroup: approved.state.controlLine.byGroup[again.bcmKey],
  })
  assert.equal(table.labels.at(-1), "END-P1173")
  assert.deepEqual(table.localX, again.localX)
  assert.deepEqual(table.elevations, again.elevations)
  assert.equal(table.nodeNumbers[0], 700)
  assert.equal(table.nodeNumbers.at(-1), 700 + again.labels.length - 1)
  assert.equal(table.localX[0], 0.05)
  assert.equal(table.stages[0].controlLines[0], 0)
  assert.equal(table.stages[0].controlLines[1], 3)
})

test("H camber approval does not change segment, gap, stations, or deflections", () => {
  const base = approvedFromFixture()
  const reference = methodBDeflectionReference(base, 1)
  const beforeSegments = JSON.stringify(base.segment)
  const beforeDeflection = JSON.stringify(base.constructionDeflection)
  const beforeX = reference.localX.slice()
  const applied = applyControlLine(
    withControlLineGroup(base, reference.bcmKey, 1, reference.ids, reference.ids.map(() => 4)),
    base,
  )
  assert.equal(applied.ok, true)
  assert.equal(JSON.stringify(applied.state.segment), beforeSegments)
  assert.equal(JSON.stringify(applied.state.constructionDeflection), beforeDeflection)
  assert.deepEqual(methodBDeflectionReference(applied.state, 1).localX, beforeX)
  const loaded = applySaved(JSON.parse(JSON.stringify(approvedPayload(applied.state))), freshState())
  assert.ok(loaded)
  assert.equal(loaded.controlLine.byGroup[reference.bcmKey].nodes[0].camber, 4)
  assert.equal(JSON.stringify(loaded.segment.byGroup), JSON.stringify(applied.state.segment.byGroup))
  assert.deepEqual(loaded.constructionDeflection, applied.state.constructionDeflection)
})

test("I blank deflections stay blank and missing camber is identified", () => {
  assert.equal(controlLineMm(null, 5), null)
  assert.equal(controlLineMm(0, 8), 8)
  assert.deepEqual(stageControlLine([null, 0, 3], [5, 8, null]), [null, 8, null])
  const ids = ["n0", "n1"]
  assert.deepEqual(approvedStageControlLine([0, null], undefined, ids), [null, null])
  const table = buildControlLineTable({
    labels: ["S01", "S02"],
    ids,
    localX: [0, 1],
    elevations: [10, 11],
    nodeNumbers: [1, 2],
    stages: [{ name: "Stage 1", deflections: [null, 0] }],
    draftGroup: undefined,
    approvedGroup: undefined,
  })
  assert.equal(table.approvalMessage, camberApprovalMessage(undefined))
  assert.match(table.approvalMessage, /Camber approval is required/)
  assert.deepEqual(table.cambers, [0, 0])
  assert.deepEqual(table.stages[0].controlLines, [null, null])
  const kept = reconcileCamber(
    { nodes: [{ id: "n0", camber: 1 }, { id: "removed-node", camber: 6 }, { id: "n1", camber: 2 }] },
    ids,
  )
  assert.deepEqual(kept.cambers, [1, 2])
  assert.equal(kept.preserved[0].id, "removed-node")
  assert.equal(kept.preserved[0].camber, 6)
  assert.match(kept.review, /removed-node/)
})

test("J survey stage selection is stored per segment and survives a camber edit", () => {
  const base = approvedFromFixture()
  const reference = methodBDeflectionReference(base, 0)
  const selected = withControlLineSurveyStage(base, reference.bcmKey, 0, reference.ids, 1, "CS102_PierTable_Prestress")
  assert.equal(surveyStageForNode(selected.controlLine.byGroup[reference.bcmKey], reference.ids[1]), "CS102_PierTable_Prestress")
  assert.equal(surveyStageForNode(selected.controlLine.byGroup[reference.bcmKey], reference.ids[0]), "")
  const edited = withControlLineGroup(selected, reference.bcmKey, 0, reference.ids, reference.ids.map(() => 3))
  assert.equal(surveyStageForNode(edited.controlLine.byGroup[reference.bcmKey], reference.ids[1]), "CS102_PierTable_Prestress")
  const applied = applyControlLine(edited, base)
  assert.equal(applied.ok, true)
  assert.equal(surveyStageForNode(applied.state.controlLine.byGroup[reference.bcmKey], reference.ids[1]), "CS102_PierTable_Prestress")
  const cleared = withControlLineSurveyStage(applied.state, reference.bcmKey, 0, reference.ids, 1, "")
  assert.equal(surveyStageForNode(cleared.controlLine.byGroup[reference.bcmKey], reference.ids[1]), "")
})
