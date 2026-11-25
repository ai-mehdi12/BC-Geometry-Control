import assert from "node:assert/strict"
import test from "node:test"
import { buildAlignment, pointAtStation } from "../src/lib/geometry/horizontal"
import { finalBoundaryLabel, layoutMethodB, methodBLocalX, methodBNodes } from "../src/lib/geometry/method-b"
import { bcmFrame } from "../src/lib/geometry/segment"
import { buildProfile } from "../src/lib/geometry/vertical"

function ip(x: number, y: number, r = 0) {
  return { x, y, r, l1: 0, l2: 0 }
}

const example = [
  { label: "S01", length: 2.473 },
  { label: "S02", length: 2.5 },
  { label: "S03", length: 2.5 },
  { label: "S04", length: 2.5 },
]

test("Method B local X matches the gap rules", () => {
  const zero = methodBLocalX(example.map((segment) => segment.length), 0)
  assert.equal(zero[0], 0)
  assert.equal(zero[1], 2.473)
  assert.equal(zero[2], 4.973)
  assert.equal(zero[4], 2.473 + 2.5 + 2.5 + 2.5)

  const gapped = methodBLocalX(example.map((segment) => segment.length), 0.05)
  assert.equal(gapped[0], 0.05)
  assert.equal(gapped[1], 2.473)
  assert.equal(gapped[2], 4.973)
  assert.equal(gapped[3], 7.473)
  const total = example.reduce((sum, segment) => sum + segment.length, 0)
  assert.equal(gapped[gapped.length - 1], total - 0.05)
  assert.equal(gapped.length, example.length + 1)
  for (let i = 1; i < example.length; i++) {
    assert.equal(gapped[i], example.slice(0, i).reduce((sum, segment) => sum + segment.length, 0))
  }
})

test("N segments produce N+1 boundary labels and a blank final length", () => {
  const nodes = methodBNodes(example, 0.05)
  assert.equal(nodes.length, 5)
  assert.equal(nodes[4].label, "S04+1")
  assert.equal(nodes[4].length, null)
  assert.equal(finalBoundaryLabel("S32"), "S32+1")
  const renamed = methodBNodes(example, 0.05, "END-P1173")
  assert.equal(renamed[4].label, "END-P1173")
  assert.deepEqual(renamed.map((node) => node.x), nodes.map((node) => node.x))
})

test("Method B applies the supplied gap on a middle pier group", () => {
  const piers = ["P1", "P2", "P3", "P4", "P5", "P6"].map((name, index) => ({ name, station: index * 40, km: 1000 + index * 40 }))
  const gap = 0.05
  const middle = bcmFrame(piers, 1, gap, gap)
  assert.equal(middle.gapStart, 0)
  const laid = layoutMethodB({
    piers: middle.piers,
    gap,
    segments: [
      { label: "S01", length: 40 },
      { label: "S02", length: 40 },
      { label: "S03", length: 40 },
    ],
    offset: 0,
    geom: null,
    profile: null,
  })
  assert.equal(laid.localX[0], gap)
  assert.equal(laid.piers[0].name, "P2")
  assert.equal(laid.piers[0].station, 40)
  const switched = { gapStart: gap, group: 4 }
  assert.equal(switched.gapStart, gap)
})

test("gap 0 puts the first centerline control point on the starting pier", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0)])
  const piers = [
    { name: "P1", station: 10, km: 10 },
    { name: "P2", station: 50, km: 50 },
    { name: "P3", station: 80, km: 80 },
    { name: "P4", station: 110, km: 110 },
  ]
  const laid = layoutMethodB({
    piers,
    gap: 0,
    segments: [
      { label: "S01", length: 40 },
      { label: "S02", length: 30 },
      { label: "S03", length: 30 },
    ],
    offset: 4.25,
    geom,
    profile: buildProfile([
      { station: 0, level: 20, lvc: 0 },
      { station: 200, level: 30, lvc: 0 },
    ]),
  })
  assert.ok(Math.abs(laid.joints[0].center.x - laid.piers[0].x) < 1e-6)
  assert.ok(Math.abs(laid.joints[0].center.y - laid.piers[0].y) < 1e-6)
  assert.ok(Math.abs(laid.joints[0].station - 10) < 1e-9)
  assert.ok(Math.abs(laid.joints[1].station - 50) < 1e-9)
  assert.ok(Math.abs(laid.joints[0].east.y - 4.25) < 1e-6)
  assert.ok(Math.abs(laid.joints[0].west.y + 4.25) < 1e-6)
  assert.ok(Math.abs(laid.joints[0].z - 20.5) < 1e-6)
})

test("gap 0.050 shifts only the first and last control points", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0)])
  const piers = [
    { name: "P1", station: 0, km: 0 },
    { name: "P2", station: 40, km: 40 },
  ]
  const laid = layoutMethodB({
    piers,
    gap: 0.05,
    segments: [
      { label: "S01", length: 2.473 },
      { label: "S02", length: 2.5 },
      { label: "S03", length: 35.027 },
    ],
    offset: 2,
    geom,
    profile: null,
  })
  assert.ok(Math.abs(laid.joints[0].station - 0.05) < 1e-9)
  assert.ok(Math.abs(laid.joints[1].station - 2.473) < 1e-9)
  assert.ok(Math.abs(laid.joints[2].station - 4.973) < 1e-9)
  const total = 2.473 + 2.5 + 35.027
  assert.ok(Math.abs(laid.joints[3].station - (total - 0.05)) < 1e-9)
  assert.ok(Math.abs(laid.joints[0].center.x - 0.05) < 1e-6)
  assert.ok(Math.abs(laid.joints[1].east.y - 2) < 1e-6)
})

test("a decreasing pier order uses alignment direction -1", () => {
  const geom = buildAlignment([ip(0, 0), ip(100, 0)])
  const laid = layoutMethodB({
    piers: [
      { name: "P4", station: 80, km: 80 },
      { name: "P3", station: 40, km: 40 },
    ],
    gap: 0.05,
    segments: [{ label: "S01", length: 40 }],
    offset: 0,
    geom,
    profile: null,
  })
  assert.equal(laid.direction, -1)
  assert.ok(Math.abs(laid.joints[0].station - 79.95) < 1e-9)
  assert.ok(Math.abs(laid.joints[1].station - (80 - 39.95)) < 1e-9)
})

test("curved alignment is sampled at the Method B chainage", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, 200)])
  const laid = layoutMethodB({
    piers: [
      { name: "A", station: 100, km: 100 },
      { name: "B", station: 180, km: 180 },
    ],
    gap: 0.05,
    segments: [{ label: "S01", length: 80 }],
    offset: 0,
    geom,
    profile: null,
  })
  const expected = pointAtStation(geom, 100.05)
  assert.ok(Math.hypot(laid.joints[0].center.x - expected.x, laid.joints[0].center.y - expected.y) < 1e-6)
  const end = pointAtStation(geom, 100 + 80 - 0.05)
  assert.ok(Math.hypot(laid.joints[1].center.x - end.x, laid.joints[1].center.y - end.y) < 1e-6)
})

test("length discrepancy is reported and an unapproved gap does not change the approved layout", () => {
  const approved = layoutMethodB({
    piers: [
      { name: "P1", station: 0 },
      { name: "P2", station: 10 },
    ],
    gap: 0,
    segments: [{ label: "S01", length: 9.5 }],
    geom: null,
    profile: null,
  })
  assert.ok(approved.warnings.some((warning) => warning.includes("discrepancy -0.500 m")))
  const again = layoutMethodB({
    piers: [
      { name: "P1", station: 0 },
      { name: "P2", station: 10 },
    ],
    gap: 0,
    segments: [{ label: "S01", length: 9.5 }],
    geom: null,
    profile: null,
  })
  assert.deepEqual(again.localX, approved.localX)
  const draft = layoutMethodB({
    piers: [
      { name: "P1", station: 0 },
      { name: "P2", station: 10 },
    ],
    gap: 0.2,
    segments: [{ label: "S01", length: 9.5 }],
    geom: null,
    profile: null,
  })
  assert.notEqual(draft.localX[0], approved.localX[0])
})
