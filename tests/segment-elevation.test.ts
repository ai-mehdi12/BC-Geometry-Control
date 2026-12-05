import assert from "node:assert/strict"
import test from "node:test"
import {
  SCHEMATIC_DEPTH,
  buildSegmentElevation,
  elevationDivisions,
  elevationSegmentSpans,
  schematicDepth,
  stationToSvg,
} from "../src/lib/segment-elevation"

const piers = [
  { name: "P1", station: 1000 },
  { name: "P2", station: 1040 },
  { name: "P3", station: 1100 },
  { name: "P4", station: 1140 },
]

const nodes = [
  { label: "P1+1", x: 0.5 },
  { label: "S01", x: 10 },
  { label: "S02", x: 40 },
  { label: "S03", x: 70 },
  { label: "S04", x: 100 },
  { label: "P4", x: 139.5 },
]

test("segment stations map in proportion to the drawing width", () => {
  const model = buildSegmentElevation({ nodes, piers, direction: 1, bcmLength: 140 })
  const width = 900
  const at = (x: number) => stationToSvg(x, model.xMin, model.xMax, 40, width)
  assert.equal(model.xMin, 0)
  assert.equal(model.xMax, 140)
  assert.equal(at(0), 40)
  assert.equal(at(140), 40 + width)
  assert.ok(Math.abs(at(10) - (40 + (10 / 140) * width)) < 1e-9)
  const short = at(10) - at(0.5)
  const long = at(40) - at(10)
  assert.ok(long > short * 2)
})

test("division lines use the supplied node stations and drop a shared boundary", () => {
  const divisions = elevationDivisions([
    { label: "A", x: 12.25 },
    { label: "A", x: 12.25000001 },
    { label: "B", x: 12.25 },
    { label: "C", x: 30 },
  ])
  assert.deepEqual(divisions, [
    { x: 12.25, labels: ["A", "B"] },
    { x: 30, labels: ["C"] },
  ])
  const model = buildSegmentElevation({
    nodes: [{ label: "Kept", x: 17.25 }],
    piers,
    direction: 1,
    bcmLength: 140,
  })
  assert.equal(model.divisions[0].x, 17.25)
  assert.equal(model.schematic, true)
})

test("a four-pier frame is side span, main span, side span at the saved pier stations", () => {
  const model = buildSegmentElevation({ nodes, piers, direction: 1, bcmLength: 140 })
  assert.deepEqual(
    model.piers.map((pier) => [pier.name, pier.x, pier.kind]),
    [
      ["P1", 0, "end"],
      ["P2", 40, "interior"],
      ["P3", 100, "interior"],
      ["P4", 140, "end"],
    ],
  )
  assert.deepEqual(
    model.spans.map((span) => span.label),
    ["(SIDE SPAN)", "(MAIN SPAN)", "(SIDE SPAN)"],
  )
  assert.equal(model.spans[1].x0, 40)
  assert.equal(model.spans[1].x1, 100)
})

test("pier local X follows a decreasing chainage without a new station formula", () => {
  const reversed = [
    { name: "P1", station: 500 },
    { name: "P2", station: 460 },
    { name: "P3", station: 400 },
    { name: "P4", station: 360 },
  ]
  const model = buildSegmentElevation({ nodes: [], piers: reversed, direction: -1, bcmLength: 140 })
  assert.deepEqual(model.piers.map((pier) => pier.x), [0, 40, 100, 140])
})

test("span headings are omitted unless the frame has four piers", () => {
  const three = buildSegmentElevation({
    nodes: [],
    piers: piers.slice(0, 3),
    direction: 1,
    bcmLength: 100,
  })
  assert.deepEqual(three.spans, [])
  assert.equal(three.piers.length, 3)
})

test("a segment runs from its own station to the next boundary", () => {
  const spans = elevationSegmentSpans([
    { x: 0.05 },
    { x: 9 },
    { x: 9 },
    { x: 11 },
    { x: null },
    { x: 40 },
  ])
  assert.deepEqual(spans, [
    { index: 0, x0: 0.05, x1: 9 },
    { index: 2, x0: 9, x1: 11 },
    { index: 3, x0: 11, x1: 40 },
  ])
  const width = spans.map((span) => span.x1 - span.x0)
  assert.ok(width[0] > width[1])
  assert.equal(spans.at(-1)?.index, 3)
})

test("schematic haunch is flat over the main piers and shallow at the closure", () => {
  const model = buildSegmentElevation({ nodes, piers, direction: 1, bcmLength: 140 })
  const depth = (x: number) => schematicDepth(x, model.soffit)
  assert.deepEqual(model.divisions.map((item) => item.x), nodes.map((node) => node.x))
  assert.equal(depth(0), SCHEMATIC_DEPTH.end)
  assert.equal(depth(40), SCHEMATIC_DEPTH.pier)
  assert.equal(depth(41), SCHEMATIC_DEPTH.pier)
  assert.equal(depth(70), SCHEMATIC_DEPTH.center)
  assert.ok(SCHEMATIC_DEPTH.end < SCHEMATIC_DEPTH.center && SCHEMATIC_DEPTH.center < SCHEMATIC_DEPTH.pier)
  assert.ok(depth(8) < depth(24) && depth(24) < depth(40))
  assert.ok(depth(70) < depth(56) && depth(56) < depth(42))
  const table = model.soffit.filter((piece) => piece.mode === "flat" && piece.d0 === SCHEMATIC_DEPTH.pier)
  assert.ok(table.length >= 2)
})
