import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import {
  applyConstructionDeflection,
  methodBDeflectionReference,
  reconcileDeflectionGroup,
  setDeflectionGroup,
} from "../src/lib/construction-deflection"
import { layoutMethodB, nodeStorageId } from "../src/lib/geometry/method-b"
import { applyProject, applySaved, applySegment, bcmKeyForIndex, freshState, picture, type AppState, type SegmentRow } from "../src/lib/model"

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

function withBcm(
  state: AppState,
  index: number,
  patch: { endGap?: number | null; finalLabel?: string; segments?: SegmentRow[] },
) {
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

const exampleLengths: SegmentRow[] = [
  { label: "S01", length: 2.473 },
  { label: "S02", length: 2.5 },
  { label: "S03", length: 2.5 },
  { label: "S04", length: 92.527 },
]

test("A each BCM keeps its own approved End Gap", () => {
  const base = approvedFromFixture()
  const draft = withBcm(withBcm(withBcm(base, 0, { endGap: 0.05, segments: exampleLengths }), 1, { endGap: 0 }), 2, { endGap: 0.025 })
  const applied = applySegment(draft, base)
  assert.equal(applied.ok, true)
  const saved = applied.state
  const checks: Array<[number, number]> = [
    [0, 0.05],
    [1, 0],
    [2, 0.025],
    [0, 0.05],
    [2, 0.025],
    [1, 0],
  ]
  for (const [index, gap] of checks) {
    const view = atGroup(saved, index)
    assert.equal(view.group.endGap, gap)
    const reference = methodBDeflectionReference(saved, index)
    assert.equal(reference.gap, gap)
    assert.equal(reference.localX[0], gap)
  }
  const first = methodBDeflectionReference(saved, 0)
  assert.equal(first.localX[1], 2.473)
  assert.equal(first.localX[2], 4.973)
  assert.equal(first.localX[3], 7.473)
  assert.ok(Math.abs(first.localX[4] - (100 - 0.05)) < 1e-9)
})

test("B an unapplied End Gap stays on that BCM and does not change approved deflection", () => {
  const base = approvedFromFixture()
  const approved = applySegment(withBcm(base, 1, { endGap: 0 }), base).state
  const otherBefore = methodBDeflectionReference(approved, 0).localX.join("|")
  const draft = withBcm(approved, 1, { endGap: 0.075 })
  assert.equal(atGroup(draft, 1).group.endGap, 0.075)
  assert.equal(methodBDeflectionReference(approved, 1).gap, 0)
  assert.equal(methodBDeflectionReference(approved, 1).localX[0], 0)
  assert.equal(atGroup(approved, 0).group.endGap, atGroup(draft, 0).group.endGap)
  assert.equal(methodBDeflectionReference(approved, 0).localX.join("|"), otherBefore)
  assert.equal(atGroup(draft, 2).group.endGap, atGroup(approved, 2).group.endGap)
})

test("C Apply updates only the selected BCM gap, stations, and control points", () => {
  const base = approvedFromFixture()
  const approved = applySegment(withBcm(base, 1, { endGap: 0, segments: exampleLengths }), base).state
  const before = methodBDeflectionReference(approved, 1)
  const other = methodBDeflectionReference(approved, 0).localX.join("|")
  const applied = applySegment(withBcm(approved, 1, { endGap: 0.075 }), approved)
  assert.equal(applied.ok, true)
  const next = methodBDeflectionReference(applied.state, 1)
  assert.equal(atGroup(applied.state, 1).group.endGap, 0.075)
  assert.equal(next.localX[0], 0.075)
  assert.ok(Math.abs((next.localX.at(-1) || 0) - ((before.localX.at(-1) || 0) - 0.075)) < 1e-9)
  assert.notEqual(next.localX[0], before.localX[0])
  assert.equal(methodBDeflectionReference(applied.state, 0).localX.join("|"), other)
  assert.equal(atGroup(applied.state, 2).group.endGap, atGroup(approved, 2).group.endGap)
  const view = atGroup(applied.state, 1)
  const laid = layoutMethodB({
    piers: view.frame.piers,
    gap: 0.075,
    segments: view.segments,
    offset: Number(applied.state.info.controlPointOffset) || 0,
    geom: view.appliedGeom,
    profile: view.appliedProfile,
  })
  assert.equal(laid.piers[0].name, applied.state.span.piers[1].name)
  assert.ok(Math.abs((laid.joints[0].station ?? 0) - (laid.startStation ?? 0)) < 1e-9)
})

test("D a custom final label is saved and does not move the final X", () => {
  const base = approvedFromFixture()
  const segments = Array.from({ length: 32 }, (_, index) => ({
    label: `S${String(index + 1).padStart(2, "0")}`,
    length: index === 0 ? 2.473 : 2.5,
  }))
  const prepared = applySegment(withBcm(base, 0, { endGap: 0.05, segments, finalLabel: "" }), base)
  assert.equal(prepared.ok, true)
  const before = methodBDeflectionReference(prepared.state, 0)
  assert.equal(before.labels.at(-1), "S32+1")
  const renamed = applySegment(withBcm(prepared.state, 0, { finalLabel: "END-P1173" }), prepared.state)
  assert.equal(renamed.ok, true)
  const after = methodBDeflectionReference(renamed.state, 0)
  assert.equal(after.labels.at(-1), "END-P1173")
  assert.deepEqual(after.localX, before.localX)
  assert.deepEqual(after.elevations, before.elevations)
  assert.equal(atGroup(renamed.state, 1).group.finalLabel, "")
})

test("E and I each BCM label and gap survive a reload", () => {
  const base = approvedFromFixture()
  const draft = withBcm(
    withBcm(withBcm(base, 0, { endGap: 0.05, finalLabel: "END-P1173" }), 1, { endGap: 0, finalLabel: "END-P1174" }),
    2,
    { endGap: 0.025, finalLabel: "N33" },
  )
  const applied = applySegment(draft, base)
  assert.equal(applied.ok, true)
  const loaded = applySaved(JSON.parse(JSON.stringify(applied.state)), freshState())
  assert.ok(loaded)
  assert.equal(atGroup(loaded, 0).group.endGap, 0.05)
  assert.equal(atGroup(loaded, 0).group.finalLabel, "END-P1173")
  assert.equal(atGroup(loaded, 1).group.endGap, 0)
  assert.equal(atGroup(loaded, 1).group.finalLabel, "END-P1174")
  assert.equal(atGroup(loaded, 2).group.endGap, 0.025)
  assert.equal(atGroup(loaded, 2).group.finalLabel, "N33")
  assert.equal(methodBDeflectionReference(loaded, 3).labels.at(-1)?.endsWith("+1"), true)
})

test("F renaming the final node does not change its coordinates", () => {
  const base = approvedFromFixture()
  const applied = applySegment(withBcm(base, 0, { endGap: 0.05, segments: exampleLengths, finalLabel: "END-P1173" }), base)
  assert.equal(applied.ok, true)
  const view = atGroup(applied.state, 0)
  const named = layoutMethodB({
    piers: view.frame.piers,
    gap: 0.05,
    segments: view.segments,
    offset: Number(applied.state.info.controlPointOffset) || 0,
    geom: view.appliedGeom,
    profile: view.appliedProfile,
    finalLabel: "END-P1173",
  })
  const generated = layoutMethodB({
    piers: view.frame.piers,
    gap: 0.05,
    segments: view.segments,
    offset: Number(applied.state.info.controlPointOffset) || 0,
    geom: view.appliedGeom,
    profile: view.appliedProfile,
  })
  const lastNamed = named.joints.at(-1)
  const lastGenerated = generated.joints.at(-1)
  assert.equal(named.nodes.at(-1)?.label, "END-P1173")
  assert.equal(named.localX.at(-1), generated.localX.at(-1))
  assert.equal(lastNamed?.center?.x, lastGenerated?.center?.x)
  assert.equal(lastNamed?.center?.y, lastGenerated?.center?.y)
  assert.equal(lastNamed?.z, lastGenerated?.z)
  assert.equal(lastNamed?.east?.x, lastGenerated?.east?.x)
})

test("G a renamed final node keeps its deflection values and node number", () => {
  const base = approvedFromFixture()
  const prepared = applySegment(withBcm(base, 0, { endGap: 0.05, segments: exampleLengths }), base)
  assert.equal(prepared.ok, true)
  const before = methodBDeflectionReference(prepared.state, 0)
  const entered = setDeflectionGroup(
    prepared.state,
    {
      nodes: before.labels.map((label, index) => ({ label, nodeNumber: 400 + index })),
      stages: [{ name: "Stage 1", deflections: before.labels.map((_, index) => (index === before.labels.length - 1 ? 6.25 : -1.5)) }],
    },
    before.labels,
    before.ids,
    before.legacyFinalLabel,
  )
  const saved = applyConstructionDeflection(entered, prepared.state)
  assert.equal(saved.ok, true)
  const renamed = applySegment(withBcm(saved.state, 0, { finalLabel: "END-P1173" }), saved.state)
  assert.equal(renamed.ok, true)
  const after = methodBDeflectionReference(renamed.state, 0)
  assert.equal(after.labels.at(-1), "END-P1173")
  assert.deepEqual(after.localX, before.localX)
  const kept = reconcileDeflectionGroup(renamed.state.constructionDeflection.byGroup["0"], after.labels, after.ids, after.legacyFinalLabel)
  assert.equal(kept.nodes.at(-1)?.nodeNumber, 400 + before.labels.length - 1)
  assert.equal(kept.stages[0].deflections.at(-1), 6.25)
  assert.equal(kept.nodes[0]?.nodeNumber, 400)
  assert.equal(kept.stages[0].deflections[0], -1.5)
  assert.equal(kept.nodes.at(-1)?.id, nodeStorageId(after.bcmKey, before.labels.length - 1, before.labels.length))
  const reapplied = applyConstructionDeflection(renamed.state, renamed.state)
  assert.equal(reapplied.ok, true)
  const stored = reapplied.state.constructionDeflection.byGroup["0"]
  const finalNode = stored?.nodes.find((node) => node.label === "END-P1173")
  assert.ok(finalNode)
  assert.equal(finalNode?.nodeNumber, 400 + before.labels.length - 1)
  assert.ok(finalNode?.id?.endsWith("#final"))
  const finalIndex = stored?.nodes.findIndex((node) => node.id === finalNode?.id) ?? -1
  assert.equal(stored?.stages[0].deflections[finalIndex], 6.25)
  assert.equal(stored?.nodes[0]?.nodeNumber, 400)
  assert.equal(stored?.stages[0].deflections[0], -1.5)
})

test("H control points use the selected BCM starting pier", () => {
  const approved = approvedFromFixture()
  for (const index of [1, 2]) {
    const view = atGroup(approved, index)
    const reference = methodBDeflectionReference(approved, index)
    const laid = layoutMethodB({
      piers: view.frame.piers,
      gap: reference.gap,
      segments: view.segments,
      offset: Number(approved.info.controlPointOffset) || 0,
      geom: view.appliedGeom,
      profile: view.appliedProfile,
      finalLabel: view.group.finalLabel,
    })
    assert.equal(laid.piers[0].name, approved.span.piers[index].name)
    assert.equal(laid.piers[0].name, view.frame.piers[0].name)
    assert.notEqual(laid.piers[0].name, approved.span.piers[0].name)
    assert.ok(Math.abs((laid.joints[0].station ?? 0) - reference.localX[0] * laid.direction - (view.frame.piers[0].station ?? 0)) < 1e-6)
    assert.ok(laid.joints[0].center)
    const previous = atGroup(approved, index - 1)
    assert.notEqual(laid.piers[0].name, previous.frame.piers[0].name)
  }
})

test("J existing segment lengths and deflection records survive migration", () => {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/data/project.json")
  const raw = JSON.parse(fs.readFileSync(file, "utf8"))
  const loaded = applySaved(raw, freshState())
  assert.ok(loaded)
  for (const [key, value] of Object.entries(raw.segment.byGroup || {})) {
    const group = value as { segments?: SegmentRow[] }
    const mapped = bcmKeyForIndex(loaded.span.piers, Number(key))
    assert.ok(mapped)
    assert.deepEqual(
      loaded.segment.byGroup[mapped].segments.map((segment) => segment.length),
      (group.segments || []).map((segment) => segment.length),
    )
    assert.equal(loaded.segment.byGroup[mapped].endGap, null)
  }
  assert.equal(loaded.segment.gapStart, Number(raw.segment.gapStart) || 0)
  assert.equal(loaded.segment.gapReview, "")
  const again = applySaved(JSON.parse(JSON.stringify(loaded)), freshState())
  assert.ok(again)
  assert.deepEqual(again.segment.byGroup, loaded.segment.byGroup)
  assert.deepEqual(again.constructionDeflection, loaded.constructionDeflection)
})

test("a legacy project End Gap is kept for the selected BCM only", () => {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/data/project.json")
  const raw = JSON.parse(fs.readFileSync(file, "utf8"))
  raw.segment.gapStart = 0.05
  raw.segment.group = 1
  const loaded = applySaved(raw, freshState())
  assert.ok(loaded)
  const owner = bcmKeyForIndex(loaded.span.piers, 1)
  const other = bcmKeyForIndex(loaded.span.piers, 0)
  assert.ok(owner && other)
  assert.equal(loaded.segment.byGroup[owner].endGap, 0.05)
  assert.equal(loaded.segment.byGroup[other].endGap, null)
  assert.match(loaded.segment.gapReview, /0\.05/)
  assert.match(loaded.segment.gapReview, new RegExp(loaded.span.piers[1].name))
  const assigned = Object.values(loaded.segment.byGroup).filter((group) => group.endGap != null)
  assert.equal(assigned.length, 1)
  const again = applySaved(JSON.parse(JSON.stringify({ ...loaded, segment: { ...loaded.segment, group: 3 } })), freshState())
  assert.ok(again)
  assert.equal(again.segment.byGroup[bcmKeyForIndex(again.span.piers, 3) || ""]?.endGap ?? null, null)
  assert.equal(again.segment.byGroup[owner].endGap, 0.05)
})

test("clearing a final label restores the generated label and a duplicate is rejected", () => {
  const base = approvedFromFixture()
  const named = applySegment(withBcm(base, 0, { finalLabel: "END-P1173" }), base)
  assert.equal(named.ok, true)
  const cleared = applySegment(withBcm(named.state, 0, { finalLabel: "   " }), named.state)
  assert.equal(cleared.ok, true)
  assert.equal(atGroup(cleared.state, 0).group.finalLabel, "")
  const reference = methodBDeflectionReference(cleared.state, 0)
  assert.equal(reference.labels.at(-1), reference.legacyFinalLabel)
  const duplicate = applySegment(withBcm(cleared.state, 0, { finalLabel: reference.labels[0] }), cleared.state)
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.state, cleared.state)
  assert.equal(atGroup(cleared.state, 0).group.finalLabel, "")
})

test("a new BCM does not inherit the previous BCM End Gap", () => {
  const base = approvedFromFixture()
  const saved = applySegment(withBcm(base, 0, { endGap: 0.05 }), base).state
  assert.equal(atGroup(saved, 1).group.endGap, null)
  assert.equal(methodBDeflectionReference(saved, 1).gap, 0)
  assert.equal(methodBDeflectionReference(saved, 1).localX[0], 0)
  assert.equal(methodBDeflectionReference(saved, 0).gap, 0.05)
})
