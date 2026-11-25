import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import {
  applyConstructionDeflection,
  constructionDeflectionChanged,
  deflectionColumnLabels,
  deflectionReviewMessage,
  methodBDeflectionReference,
  parseClipboardGrid,
  preserveUnmatchedNodes,
  readDeflectionMm,
  reconcileDeflectionGroup,
  setDeflectionGroup,
  theoreticalBoundaryElevations,
} from "../src/lib/construction-deflection"
import { layoutMethodB } from "../src/lib/geometry/method-b"
import { applyProject, applySaved, freshState, picture, type AppState } from "../src/lib/model"

function approvedFromFixture(): AppState {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/data/project.json")
  const loaded = applySaved(JSON.parse(fs.readFileSync(file, "utf8")), freshState())
  assert.ok(loaded)
  const applied = applyProject(loaded, loaded)
  assert.equal(applied.ok, true)
  return applied.state
}

test("parseClipboardGrid reads tab-separated Excel blocks", () => {
  const grid = parseClipboardGrid("Stage A\t-1.2\t\r\nStage B\t0\t3.5\r\n")
  assert.deepEqual(grid, [
    ["Stage A", "-1.2", ""],
    ["Stage B", "0", "3.5"],
  ])
})

test("readDeflectionMm keeps blanks and negative decimals", () => {
  assert.equal(readDeflectionMm(""), null)
  assert.equal(readDeflectionMm("-2.375"), -2.375)
  assert.equal(readDeflectionMm("not-a-number"), undefined)
})

test("deflection columns include the trailing boundary label", () => {
  const approved = approvedFromFixture()
  const columns = deflectionColumnLabels(approved, 0)
  assert.ok(columns.length >= 3)
  assert.equal(columns[columns.length - 1], `${columns[columns.length - 2]}+1`)
})

test("X and theoretical elevation come from the Segment Method B layout", () => {
  const approved = approvedFromFixture()
  const reference = methodBDeflectionReference(approved, 0)
  const view = picture({ ...approved, segment: { ...approved.segment, group: 0 } })
  const laid = layoutMethodB({
    piers: view.frame.piers,
    gap: reference.gap,
    segments: view.segments,
    offset: Number(approved.info.controlPointOffset) || 0,
    geom: view.appliedGeom,
    profile: view.appliedProfile,
  })
  assert.deepEqual(reference.labels, laid.nodes.map((node) => node.label))
  assert.deepEqual(reference.localX, laid.localX)
  assert.deepEqual(reference.elevations, laid.joints.map((joint) => joint.z))
  assert.deepEqual(theoreticalBoundaryElevations(approved, 0), reference.elevations)
  assert.equal(reference.labels.length, view.segments.length + 1)
  assert.equal(reference.localX[0], approved.segment.gapStart)
  assert.equal(reference.localX[1], view.segments[0].length)
  const total = view.segments.reduce((sum: number, segment: { length: number }) => sum + segment.length, 0)
  assert.ok(Math.abs(reference.localX[reference.localX.length - 1] - (total - approved.segment.gapStart)) < 1e-9)
})

test("a nonzero gap and a second pier group use that group's Method B stations", () => {
  const approved = approvedFromFixture()
  const lengths = [2.473, 2.5, 95.027]
  const key = picture({ ...approved, segment: { ...approved.segment, group: 0 } }).key
  const gapped = {
    ...approved,
    segment: {
      ...approved.segment,
      gapStart: 9,
      byGroup: {
        ...approved.segment.byGroup,
        [key]: {
          edited: true,
          selected: 0,
          segments: lengths.map((length, index) => ({ label: `S${String(index + 1).padStart(2, "0")}`, length })),
          endGap: 0.05,
          finalLabel: "",
        },
      },
    },
  }
  const reference = methodBDeflectionReference(gapped, 0)
  assert.equal(reference.localX[0], 0.05)
  assert.equal(reference.localX[1], 2.473)
  assert.equal(reference.localX[2], 4.973)
  assert.ok(Math.abs(reference.localX[3] - (100 - 0.05)) < 1e-9)
  const first = methodBDeflectionReference(approved, 0)
  const second = methodBDeflectionReference(approved, 1)
  assert.ok(second.labels.length >= 2)
  assert.notEqual(first.localX.join("|"), second.localX.join("|"))
  assert.notEqual(first.elevations[0], second.elevations[0])
  const unapproved = methodBDeflectionReference(
    {
      ...gapped,
      segment: {
        ...gapped.segment,
        byGroup: {
          ...gapped.segment.byGroup,
          [key]: { ...gapped.segment.byGroup[key], endGap: 1.25 },
        },
      },
    },
    0,
  )
  assert.equal(unapproved.localX[0], 1.25)
  assert.equal(reference.localX[0], 0.05)
  assert.equal(reference.gap, 0.05)
})

test("reconcile preserves node numbers and deflections by segment label", () => {
  const stored = reconcileDeflectionGroup(
    {
      nodes: [
        { label: "S01", nodeNumber: 101 },
        { label: "S02", nodeNumber: 102 },
        { label: "S02+1", nodeNumber: 103 },
      ],
      stages: [{ name: "Cast 1", deflections: [-1.2, 0.5, null] }],
    },
    ["S02", "S01", "S01+1"],
  )
  assert.equal(stored.nodes[0].label, "S02")
  assert.equal(stored.nodes[0].nodeNumber, 102)
  assert.equal(stored.stages[0].deflections[0], 0.5)
  assert.equal(stored.stages[0].deflections[1], -1.2)
  const kept = preserveUnmatchedNodes(stored, {
    nodes: [
      { label: "S02", nodeNumber: 102 },
      { label: "S01", nodeNumber: 101 },
      { label: "S02+1", nodeNumber: 103 },
    ],
    stages: [{ name: "Cast 1", deflections: [0.5, -1.2, 9] }],
  })
  assert.equal(kept.nodes[3]?.label, "S02+1")
  assert.equal(kept.nodes[3]?.nodeNumber, 103)
  assert.equal(kept.stages[0].deflections[1], -1.2)
  assert.equal(kept.stages[0].deflections[3], 9)
  assert.match(deflectionReviewMessage(kept, ["S02", "S01", "S01+1"]), /S02\+1/)
})

test("construction deflection Apply saves and invalid values do not replace approved data", () => {
  const approved = approvedFromFixture()
  const columns = deflectionColumnLabels(approved, 0)
  assert.ok(columns.length >= 3)
  const draft = setDeflectionGroup(
    approved,
    {
      nodes: columns.map((label, index) => ({ label, nodeNumber: 1000 + index })),
      stages: [
        {
          name: "Stage 1",
          deflections: columns.map((_, index) => (index === 0 ? -1.25 : index === columns.length - 2 ? 2.5 : null)),
        },
        { name: "Stage 2", deflections: columns.map(() => null) },
      ],
    },
    columns,
  )
  assert.equal(constructionDeflectionChanged(draft, approved), true)
  const saved = applyConstructionDeflection(draft, approved)
  assert.equal(saved.ok, true)
  assert.equal(constructionDeflectionChanged(saved.state, approved), true)
  assert.equal(constructionDeflectionChanged(saved.state, saved.state), false)
  assert.equal(saved.state.constructionDeflection.byGroup["0"]?.stages[0].deflections[0], -1.25)

  const broken = setDeflectionGroup(
    saved.state,
    {
      ...saved.state.constructionDeflection.byGroup["0"]!,
      stages: [{ name: "", deflections: columns.map((_, index) => (index === 0 ? Number.NaN : null)) }],
    },
    columns,
  )
  const rejected = applyConstructionDeflection(broken, saved.state)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.state.constructionDeflection.byGroup["0"]?.stages[0].deflections[0], -1.25)
})
