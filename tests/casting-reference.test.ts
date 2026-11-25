import assert from "node:assert/strict"
import test from "node:test"
import DxfParser from "dxf-parser"
import {
  SEGMENT_TABLE_COLUMNS,
  applyCastingReferences,
  offsetByNormal,
  readReferences,
  referenceAssignmentErrors,
  referencesEqual,
  remapReferencesAfterDelete,
} from "../src/lib/geometry/casting-reference"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { layoutMethodB, nodeStorageId } from "../src/lib/geometry/method-b"
import { alignmentTangent, placeOnAlignment } from "../src/lib/geometry/span"
import { segmentPlanDxf, segmentPlanInputsDiffer } from "../src/lib/cad/segment-plan-dxf"
import { applySaved, applySegment, freshState, segmentChanged } from "../src/lib/model"
import { buildProfile } from "../src/lib/geometry/vertical"

function ip(x: number, y: number, r = 0) {
  return { x, y, r, l1: 0, l2: 0 }
}

function dot(a: { x: number; y: number }, b: { x: number; y: number }) {
  return a.x * b.x + a.y * b.y
}

function curveLayout(gap = 0) {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, 200)])
  const arc = (100 * Math.PI) / 2
  const profile = buildProfile([
    { station: 0, level: 30, lvc: 0 },
    { station: 400, level: 32, lvc: 0 },
  ])
  const laid = layoutMethodB({
    piers: [
      { name: "P1", station: 100 },
      { name: "P2", station: 100 + arc / 2 },
      { name: "P3", station: 100 + arc },
      { name: "P4", station: 100 + arc + 20 },
    ],
    gap,
    segments: [
      { label: "P1_End", length: arc / 2 },
      { label: "P2", length: arc / 2 },
      { label: "P3", length: 20 },
    ],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P4_End",
  })
  const key = "P1::P4"
  const ids = laid.joints.map((_, index) => nodeStorageId(key, index, laid.joints.length))
  return { geom, laid, ids, key, arc }
}

test("A the segment table columns are in the required order", () => {
  assert.deepEqual(SEGMENT_TABLE_COLUMNS, ["#", "Segment Node Label", "First", "Reference Node", "X (m)", "Length (m)"])
})

test("B selected First labels are the reference choices", () => {
  const { laid, ids } = curveLayout()
  const labels = laid.nodes.map((node) => node.label)
  const references = { first: [ids[0], ids[1], ids[2], ids[3]], assign: {} }
  const choices = references.first.map((id) => labels[ids.indexOf(id)])
  assert.deepEqual(choices, ["P1_End", "P2", "P3", "P4_End"])
  assert.equal(referenceAssignmentErrors(references, ids, labels).length, 0)
})

test("C a First node normal is perpendicular to the station tangent", () => {
  const { geom, laid, ids } = curveLayout()
  const references = { first: [ids[0], ids[1]], assign: {} }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  for (const index of [0, 1]) {
    const joint = oriented.joints[index]
    const tangent = alignmentTangent(geom, joint.station)
    const normal = joint.normal
    assert.ok(tangent && normal)
    assert.ok(Math.abs(dot(tangent, normal)) < 1e-9)
    const east = { x: joint.east.x - joint.center.x, y: joint.east.y - joint.center.y }
    const west = { x: joint.west.x - joint.center.x, y: joint.west.y - joint.center.y }
    assert.ok(Math.abs(dot(east, tangent)) < 1e-9)
    assert.ok(Math.abs(dot(west, tangent)) < 1e-9)
    assert.ok(Math.abs(Math.hypot(east.x, east.y) - 2.5) < 1e-9)
    assert.ok(Math.abs(Math.hypot(west.x, west.y) - 2.5) < 1e-9)
  }
})

test("D and E dependent nodes use the selected reference normal", () => {
  const { geom, laid, ids } = curveLayout()
  const toP2 = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[1], ids[2]], assign: { [ids[0]]: ids[1], [ids[3]]: ids[1] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  const p2 = toP2.joints[1].normal
  for (const index of [0, 3]) {
    const joint = toP2.joints[index]
    const offset = { x: joint.east.x - joint.center.x, y: joint.east.y - joint.center.y }
    assert.ok(Math.abs(dot(offset, p2) - 2.5) < 1e-9)
    assert.ok(Math.abs(dot(offset, { x: -p2.y, y: p2.x })) < 1e-9)
  }
  const toP3 = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[1], ids[2]], assign: { [ids[0]]: ids[2] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  const towardP3 = { x: toP3.joints[0].east.x - toP3.joints[0].center.x, y: toP3.joints[0].east.y - toP3.joints[0].center.y }
  const towardP2 = { x: toP2.joints[0].east.x - toP2.joints[0].center.x, y: toP2.joints[0].east.y - toP2.joints[0].center.y }
  assert.ok(Math.hypot(towardP3.x - towardP2.x, towardP3.y - towardP2.y) > 0.5)
  assert.ok(Math.abs(dot(towardP3, toP3.joints[2].normal) - 2.5) < 1e-9)
})

test("F a curved dependent node keeps the reference orientation", () => {
  const { geom, laid, ids } = curveLayout()
  const oriented = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[0]], assign: { [ids[1]]: ids[0] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  const own = alignmentTangent(geom, oriented.joints[1].station)
  const used = { x: oriented.joints[1].east.x - oriented.joints[1].center.x, y: oriented.joints[1].east.y - oriented.joints[1].center.y }
  const reference = oriented.joints[0].normal
  assert.ok(Math.abs(dot(used, reference) - 2.5) < 1e-9)
  assert.ok(Math.abs(dot(used, own)) > 0.2)
})

test("decreasing chainage keeps East on the left of increasing station", () => {
  const geom = buildAlignment([ip(0, 0), ip(300, 0)])
  const laid = layoutMethodB({
    piers: [
      { name: "P4", station: 250 },
      { name: "P1", station: 50 },
    ],
    gap: 0,
    segments: [{ label: "P4_End", length: 200 }],
    offset: 3,
    geom,
    finalLabel: "P1_End",
  })
  const ids = laid.joints.map((_, index) => nodeStorageId("P4::P1", index, laid.joints.length))
  const oriented = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[0]], assign: { [ids[1]]: ids[0] } },
    ids,
    eastOffset: 3,
    westOffset: 3,
  })
  for (const joint of oriented.joints) {
    const east = placeOnAlignment(geom, joint.station, 3)
    const west = placeOnAlignment(geom, joint.station, -3)
    assert.ok(east && west && joint.center)
    assert.ok(Math.hypot(joint.east.x - east.x, joint.east.y - east.y) < 1e-9)
    assert.ok(Math.hypot(joint.west.x - west.x, joint.west.y - west.y) < 1e-9)
    assert.equal(joint.center.x, placeOnAlignment(geom, joint.station, 0)?.x)
  }
})

test("G centers, stations, and elevations stay on the Method B layout", () => {
  const { geom, laid, ids } = curveLayout(0.05)
  const before = laid.joints.map((joint) => ({ station: joint.station, center: { ...joint.center }, z: joint.z }))
  const oriented = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[1]], assign: { [ids[0]]: ids[1], [ids[2]]: ids[1] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  oriented.joints.forEach((joint, index) => {
    assert.equal(joint.station, before[index].station)
    assert.equal(joint.z, before[index].z)
    assert.equal(joint.center.x, before[index].center.x)
    assert.equal(joint.center.y, before[index].center.y)
  })
  assert.ok(Math.abs(oriented.joints[0].station - (100 + 0.05)) < 1e-9)
})

test("H the control-point result is the reference geometry and an empty assignment stays local", () => {
  const { geom, laid, ids } = curveLayout()
  const local = laid.joints[1].east
  const oriented = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[0]], assign: { [ids[2]]: ids[0] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  assert.equal(oriented.joints[1].east.x, local.x)
  assert.equal(oriented.joints[1].east.y, local.y)
  const moved = oriented.joints[2]
  const normal = oriented.joints[0].normal
  assert.ok(Math.abs(moved.east.x - (moved.center.x + normal.x * 2.5)) < 1e-9)
  assert.ok(Math.abs(moved.east.y - (moved.center.y + normal.y * 2.5)) < 1e-9)
  const unequal = offsetByNormal(moved.center, normal, 4, 1.5)
  assert.ok(Math.abs(Math.hypot(unequal.east.x - moved.center.x, unequal.east.y - moved.center.y) - 4) < 1e-9)
  assert.ok(Math.abs(Math.hypot(unequal.west.x - moved.center.x, unequal.west.y - moved.center.y) - 1.5) < 1e-9)
})

test("I plan samples and the DXF use the same East and West points", () => {
  const { geom, laid, ids } = curveLayout()
  const oriented = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[0]], assign: { [ids[1]]: ids[0] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P684_P687", layout: oriented, geom, offset: 2.5 })
  assert.equal(file.error, undefined)
  const parsed = new DxfParser().parseSync(file.text)
  assert.ok(parsed)
  const lines = parsed.entities.filter((entity) => entity.type === "LINE" && entity.layer === "SEGMENT_LINES")
  for (const joint of oriented.joints) {
    assert.ok(lines.some((entity) => {
      if (!("vertices" in entity) || entity.vertices.length < 2) return false
      const start = entity.vertices[0]
      const end = entity.vertices[1]
      return Math.hypot(start.x - joint.west.x, start.y - joint.west.y) < 1e-6 && Math.hypot(end.x - joint.east.x, end.y - joint.east.y) < 1e-6
    }))
  }
  const markers = parsed.entities.filter((entity) => entity.type === "POINT" && entity.layer === "FIRST_REFERENCE")
  assert.equal(markers.length, 1)
  const marker = markers[0]
  assert.ok("position" in marker)
  assert.ok(Math.hypot(marker.position.x - oriented.joints[0].center.x, marker.position.y - oriented.joints[0].center.y) < 1e-6)
  const edge = oriented.segments[0].outline[1]
  assert.ok(Math.abs(edge.east.x - (edge.center.x + oriented.joints[0].normal.x * 2.5)) < 1e-6)
})

test("J reference selections stay inside their own BCM", () => {
  const base = freshState()
  const first = nodeStorageId("P1::P4", 0, 3)
  const other = nodeStorageId("P4::P7", 1, 3)
  const draft = {
    ...base,
    segment: {
      ...base.segment,
      byGroup: {
        "P1::P4": {
          edited: true,
          selected: 0,
          segments: [{ label: "P1_End", length: 10 }, { label: "P2", length: 10 }],
          endGap: 0.05,
          finalLabel: "P4_End",
          references: { first: [first], assign: { [nodeStorageId("P1::P4", 1, 3)]: first } },
        },
        "P4::P7": {
          edited: true,
          selected: 0,
          segments: [{ label: "A", length: 4 }, { label: "B", length: 4 }],
          endGap: 0.2,
          finalLabel: "",
          references: { first: [other], assign: {} },
        },
      },
    },
  }
  const applied = applySegment(draft, base)
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  assert.deepEqual(applied.state.segment.byGroup["P1::P4"].references.first, [first])
  assert.deepEqual(applied.state.segment.byGroup["P4::P7"].references.first, [other])
  assert.equal(applied.state.segment.byGroup["P4::P7"].references.assign[nodeStorageId("P1::P4", 1, 3)], undefined)
  assert.equal(applied.state.segment.byGroup["P1::P4"].endGap, 0.05)
  assert.equal(applied.state.segment.byGroup["P4::P7"].endGap, 0.2)
})

test("K an approved reference survives a reload and a removed reference must be reassigned", () => {
  const base = freshState()
  const key = "P1::P2"
  const ids = [0, 1, 2].map((index) => nodeStorageId(key, index, 3))
  const draft = {
    ...base,
    segment: {
      ...base.segment,
      byGroup: {
        [key]: {
          edited: true,
          selected: 0,
          segments: [{ label: "S01", length: 12 }, { label: "S02", length: 8 }],
          endGap: 0.05,
          finalLabel: "END",
          references: { first: [ids[0]], assign: { [ids[1]]: ids[0] } },
        },
      },
    },
  }
  const applied = applySegment(draft, base)
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  const loaded = applySaved(
    {
      horizontal: applied.state.horizontal,
      vertical: applied.state.vertical,
      info: applied.state.info,
      segment: JSON.parse(JSON.stringify(applied.state.segment)),
    },
    freshState(),
  )
  assert.ok(loaded)
  assert.deepEqual(readReferences(loaded?.segment.byGroup[key].references), { first: [ids[0]], assign: { [ids[1]]: ids[0] } })
  const removed = { first: [] as string[], assign: { [ids[1]]: ids[0] } }
  const messages = referenceAssignmentErrors(removed, ids, ["S01", "S02", "END"])
  assert.ok(messages.some((message) => message.includes("S02")))
  const blocked = applySegment(
    {
      ...applied.state,
      segment: {
        ...applied.state.segment,
        byGroup: { [key]: { ...applied.state.segment.byGroup[key], references: removed } },
      },
    },
    applied.state,
  )
  assert.equal(blocked.ok, false)
  if (!blocked.ok) assert.equal(blocked.state.segment.byGroup[key].references.assign[ids[1]], ids[0])
})

test("L existing segment data and downstream records stay in place", () => {
  const base = freshState()
  const key = "P1::P2"
  const id = nodeStorageId(key, 0, 2)
  const deflection = structuredClone(base.constructionDeflection)
  const control = structuredClone(base.controlLine)
  const draft = {
    ...base,
    segment: {
      ...base.segment,
      byGroup: {
        [key]: {
          edited: true,
          selected: 0,
          segments: [{ label: "S01", length: 15 }],
          endGap: 0.05,
          finalLabel: "END",
          references: { first: [id], assign: {} },
        },
      },
    },
  }
  assert.equal(segmentChanged(draft, base), true)
  assert.equal(referencesEqual(undefined, { first: [], assign: {} }), true)
  const applied = applySegment(draft, base)
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  assert.equal(applied.state.segment.byGroup[key].segments[0].length, 15)
  assert.equal(applied.state.segment.byGroup[key].endGap, 0.05)
  assert.equal(applied.state.segment.byGroup[key].finalLabel, "END")
  assert.deepEqual(applied.state.constructionDeflection, deflection)
  assert.deepEqual(applied.state.controlLine, control)
  assert.equal(segmentPlanInputsDiffer(
    { [key]: { ...draft.segment.byGroup[key] } },
    { [key]: { segments: draft.segment.byGroup[key].segments, endGap: 0.05, finalLabel: "END", references: { first: [], assign: {} } } },
  ), true)
  const shifted = remapReferencesAfterDelete({ first: [nodeStorageId(key, 1, 3), nodeStorageId(key, 2, 3)], assign: { [nodeStorageId(key, 0, 3)]: nodeStorageId(key, 1, 3) } }, 1, 2)
  assert.equal(shifted.assign[nodeStorageId(key, 0, 3)].startsWith("missing:"), true)
  assert.ok(shifted.first.includes(nodeStorageId(key, 2, 3).replace(/#\d+$/, "#final") ? nodeStorageId(key, 2, 3) : nodeStorageId(key, 2, 3)))
})
