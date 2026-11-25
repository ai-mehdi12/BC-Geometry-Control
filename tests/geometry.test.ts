import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { importDxf } from "../src/lib/geometry/dxf"
import { buildAlignment, pointAtStation } from "../src/lib/geometry/horizontal"
import { bcmFrame, layoutSegments, seedSegments } from "../src/lib/geometry/segment"
import { layoutSpans } from "../src/lib/geometry/span"
import { buildProfile } from "../src/lib/geometry/vertical"

function ip(x, y, r = 0, l1 = 0, l2 = 0) {
  return { x, y, r, l1, l2 }
}

test("a straight run uses the distance between the end points", () => {
  const geom = buildAlignment([
    ip(516674.392, 1571713.82),
    ip(516955.3732, 1571466.4742),
  ])
  const expected = Math.hypot(516955.3732 - 516674.392, 1571466.4742 - 1571713.82)
  assert.ok(Math.abs(geom.length - expected) < 1e-6)
  assert.equal(geom.circles.length, 0)
  assert.equal(geom.warnings.length, 0)
})

test("a 90 degree circular curve places the arc between the tangents", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, 200)])
  assert.deepEqual(geom.warnings, [])
  const arc = (100 * Math.PI) / 2
  assert.ok(Math.abs(geom.length - (200 + arc)) < 1e-6)
  const bc = pointAtStation(geom, 100)
  const mid = pointAtStation(geom, 100 + arc / 2)
  const ec = pointAtStation(geom, 100 + arc)
  const end = pointAtStation(geom, geom.length)
  assert.ok(Math.hypot(bc.x - 100, bc.y) < 1e-6)
  assert.ok(Math.hypot(mid.x - 170.710678, mid.y - 29.289322) < 1e-4)
  assert.ok(Math.hypot(ec.x - 200, ec.y - 100) < 1e-6)
  assert.ok(Math.hypot(end.x - 200, end.y - 200) < 1e-6)
  assert.equal(geom.circles.length, 1)
  assert.ok(Math.hypot(geom.circles[0].x - 100, geom.circles[0].y - 100) < 1e-6)
})

test("a right-hand curve mirrors the left-hand case", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, -200)])
  assert.deepEqual(geom.warnings, [])
  const arc = (100 * Math.PI) / 2
  const ec = pointAtStation(geom, 100 + arc)
  assert.ok(Math.hypot(ec.x - 200, ec.y + 100) < 1e-6)
  assert.ok(Math.hypot(geom.circles[0].x - 100, geom.circles[0].y + 100) < 1e-6)
})

test("a 60 degree curve uses T = R tan(delta/2)", () => {
  const delta = (60 * Math.PI) / 180
  const T = 100 * Math.tan(delta / 2)
  const geom = buildAlignment([
    ip(-200, 0),
    ip(0, 0, 100),
    ip(200 * Math.cos(delta), 200 * Math.sin(delta)),
  ])
  assert.deepEqual(geom.warnings, [])
  const expected = 2 * (200 - T) + 100 * delta
  assert.ok(Math.abs(geom.length - expected) < 1e-6)
})

test("entry and exit spirals meet the same circle", () => {
  const geom = buildAlignment([ip(0, 0), ip(400, 0, 180, 40, 55), ip(400, 400)])
  assert.deepEqual(geom.warnings, [])
  const arc = geom.elements.find((el) => el.type === "arc")
  const sc = pointAtStation(geom, arc.station)
  const cs = pointAtStation(geom, arc.station + arc.length)
  const end = pointAtStation(geom, geom.length)
  assert.ok(Math.abs(Math.hypot(sc.x - arc.cx, sc.y - arc.cy) - arc.r) < 1e-4)
  assert.ok(Math.abs(Math.hypot(cs.x - arc.cx, cs.y - arc.cy) - arc.r) < 1e-4)
  assert.ok(Math.hypot(end.x - 400, end.y - 400) < 1e-4)
  assert.ok(Math.hypot(pointAtStation(geom, 0).x, pointAtStation(geom, 0).y) < 1e-6)
})

test("LVC is the parabola length centered on the PVI", () => {
  const profile = buildProfile([
    { station: 0, level: 28.8, lvc: 0 },
    { station: 395, level: 28.8, lvc: 106 },
    { station: 600, level: 21.625, lvc: 72 },
    { station: 800, level: 19.425, lvc: 0 },
  ])
  assert.deepEqual(profile.warnings, [])
  assert.ok(Math.abs(profile.elevationAt(342) - 28.8) < 1e-6)
  assert.ok(Math.abs(profile.elevationAt(448) - 26.945) < 1e-6)
  assert.ok(Math.abs(profile.elevationAt(395) - 28.33625) < 1e-6)
  assert.ok(profile.elevationAt(395) < 28.8)
  assert.ok(Math.abs(profile.curves[0].k - 106 / 3.5) < 1e-9)
  assert.ok(Math.abs(profile.curves[0].bvc - 342) < 1e-9)
  assert.ok(Math.abs(profile.curves[0].evc - 448) < 1e-9)
  assert.ok(Math.abs(profile.curves[1].k - 30) < 1e-9)
  assert.ok(Math.abs(profile.elevationAt(564) - 22.885) < 1e-6)
  assert.ok(Math.abs(profile.elevationAt(0) - 28.8) < 1e-9)
  assert.ok(Math.abs(profile.elevationAt(800) - 19.425) < 1e-9)
})

test("DXF lines and arcs become intersection points", async () => {
  const text = await readFile(new URL("./fixtures/line-arc.dxf", import.meta.url), "utf8")
  const imported = importDxf(text)
  assert.deepEqual(imported.warnings, [])
  assert.equal(imported.points.length, 4)
  assert.ok(Math.hypot(imported.points[0].x, imported.points[0].y) < 1e-6)
  assert.ok(Math.hypot(imported.points[1].x - 100, imported.points[1].y) < 1e-4)
  assert.ok(Math.hypot(imported.points[2].x - 200, imported.points[2].y - 100) < 1e-4)
  assert.ok(Math.abs(imported.points[2].r - 100) < 1e-6)
  assert.ok(Math.hypot(imported.points[2].cx - 100, imported.points[2].cy - 100) < 1e-4)
  assert.ok(Math.hypot(imported.points[3].x - 200, imported.points[3].y - 200) < 1e-4)
  const geom = buildAlignment(imported.points)
  assert.deepEqual(geom.warnings, [])
  assert.ok(Math.abs(geom.length - (200 + 50 * Math.PI)) < 1e-4)
})

test("a polyline bulge is read as a circular arc", () => {
  const bulge = Math.tan(Math.PI / 8)
  const dxf = [
    "0",
    "SECTION",
    "2",
    "ENTITIES",
    "0",
    "LWPOLYLINE",
    "8",
    "geocon",
    "90",
    "2",
    "70",
    "0",
    "10",
    "100",
    "20",
    "0",
    "42",
    String(bulge),
    "10",
    "200",
    "20",
    "100",
    "0",
    "ENDSEC",
    "0",
    "EOF",
    "",
  ].join("\n")
  const imported = importDxf(dxf)
  assert.equal(imported.points.length, 2)
  assert.ok(Math.abs(imported.points[1].r - 100) < 1e-4)
  assert.ok(Math.hypot(imported.points[1].x - 200, imported.points[1].y - 100) < 1e-3)
  assert.ok(Math.hypot(imported.points[1].cx - 100, imported.points[1].cy - 100) < 1e-2)
})

test("the first pier starts after the plan origin and later piers add span length", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0)])
  const laid = layoutSpans({
    piers: [
      { name: "P1", span: 40.248, km: 0 },
      { name: "P2", span: 30, km: 0 },
      { name: "P3", span: 0, km: 0 },
    ],
    input: "span",
    ip1: 27817.7557,
    dist: 12,
    offset: 5,
    geom,
    profile: null,
  })
  assert.deepEqual(laid.warnings, [])
  assert.ok(Math.abs(laid.piers[0].station - 12) < 1e-9)
  assert.ok(Math.abs(laid.piers[0].km - (27817.7557 + 12)) < 1e-9)
  assert.ok(Math.abs(laid.piers[1].station - 52.248) < 1e-9)
  assert.ok(Math.abs(laid.piers[2].station - 82.248) < 1e-9)
  assert.ok(Math.hypot(laid.piers[0].x - 12, laid.piers[0].y - 5) < 1e-6)
  assert.ok(Math.hypot(laid.piers[1].x - 52.248, laid.piers[1].y - 5) < 1e-6)
})

test("kilometerage input turns chainage into span length", () => {
  const geom = buildAlignment([ip(0, 0), ip(100, 0)])
  const laid = layoutSpans({
    piers: [
      { name: "P1", span: 0, km: 1012 },
      { name: "P2", span: 0, km: 1052.5 },
    ],
    input: "km",
    ip1: 1000,
    dist: 0,
    offset: 0,
    geom,
    profile: null,
  })
  assert.ok(Math.abs(laid.dist - 12) < 1e-9)
  assert.ok(Math.abs(laid.piers[0].span - 40.5) < 1e-9)
  assert.ok(Math.abs(laid.piers[0].station - 12) < 1e-9)
  assert.ok(Math.hypot(laid.piers[1].x - 52.5, laid.piers[1].y) < 1e-6)
})

test("a BCM frame is four consecutive piers and keeps gaps on the bridge ends", () => {
  const piers = ["P1", "P2", "P3", "P4", "P5", "P6"].map((name, index) => ({ name, station: index * 40 }))
  const first = bcmFrame(piers, 0, 0.5, 0.25)
  assert.deepEqual(first.piers.map((pier) => pier.name), ["P1", "P2", "P3", "P4"])
  assert.equal(first.gapStart, 0.5)
  assert.equal(first.gapEnd, 0)
  const middle = bcmFrame(piers, 1, 0.5, 0.25)
  assert.deepEqual(middle.piers.map((pier) => pier.name), ["P2", "P3", "P4", "P5"])
  assert.equal(middle.gapStart, 0)
  assert.equal(middle.gapEnd, 0)
  const last = bcmFrame(piers, 2, 0.5, 0.25)
  assert.deepEqual(last.piers.map((pier) => pier.name), ["P3", "P4", "P5", "P6"])
  assert.equal(last.gapStart, 0)
  assert.equal(last.gapEnd, 0.25)
})

test("BCM length uses the four piers and gaps only at the end piers", () => {
  const piers = [
    { name: "P1", station: 0 },
    { name: "P2", station: 30 },
    { name: "P3", station: 70 },
    { name: "P4", station: 100 },
  ]
  const seeded = seedSegments(piers, 1, 2, 2)
  assert.equal(seeded.length, 5)
  assert.ok(Math.abs(seeded.reduce((sum, segment) => sum + segment.length, 0) - 97) < 1e-6)
  const geom = buildAlignment([ip(0, 0), ip(200, 0)])
  const profile = buildProfile([
    { station: 0, level: 10, lvc: 0 },
    { station: 120, level: 22, lvc: 0 },
  ])
  const laid = layoutSegments({
    piers,
    gapStart: 1,
    gapEnd: 2,
    segments: seeded,
    offset: 1.8,
    geom,
    profile,
  })
  assert.ok(Math.abs(laid.bcmLength - 97) < 1e-9)
  assert.deepEqual(laid.warnings, [])
  assert.deepEqual(
    laid.segments.map((segment) => segment.pierName),
    ["", "P2", "", "P3", ""],
  )
  const pierSegment = laid.segments[1]
  assert.equal(pierSegment.firstCast, true)
  assert.ok(Math.abs((pierSegment.station0 + pierSegment.station1) / 2 - 30) < 1e-6)
  assert.ok(Math.abs(pierSegment.length - 2) < 1e-6)
  assert.ok(Math.abs(laid.piers[1].x - 30) < 1e-6)
  assert.ok(Math.abs(laid.piers[1].y) < 1e-6)
  assert.ok(Math.abs(laid.piers[1].z - 13) < 1e-6)
  const joint = laid.joints[0]
  assert.ok(Math.abs(joint.station - 1) < 1e-6)
  assert.ok(Math.abs(joint.center.y) < 1e-6)
  assert.ok(Math.abs(joint.east.y - 1.8) < 1e-6)
  assert.ok(Math.abs(joint.west.y + 1.8) < 1e-6)
  assert.ok(Math.abs(joint.east.x - joint.center.x) < 1e-6)
  assert.ok(Math.abs(joint.z - 10.1) < 1e-6)
})

test("typed segment lengths stay unequal and the pier segment follows the intermediate pier", () => {
  const geom = buildAlignment([ip(0, 0), ip(100, 0)])
  const laid = layoutSegments({
    piers: [
      { name: "P1", station: 0 },
      { name: "P2", station: 40 },
      { name: "P3", station: 70 },
      { name: "P4", station: 100 },
    ],
    gapStart: 0,
    gapEnd: 0,
    segments: [
      { label: "S01", length: 12.4 },
      { label: "S02", length: 3.1 },
      { label: "S03", length: 50 },
    ],
    offset: 2,
    geom,
    profile: null,
  })
  assert.deepEqual(
    laid.segments.map((segment) => segment.length),
    [12.4, 3.1, 50],
  )
  assert.equal(laid.segments[2].pierName, "P2")
  assert.equal(laid.segments[2].firstCast, true)
  assert.equal(laid.segments[1].firstCast, false)
  assert.ok(laid.warnings.some((warning) => warning.includes("BCM length is 100.000")))
  assert.ok(laid.warnings.some((warning) => warning.includes("P3 is not inside a segment")))
  assert.ok(Math.abs(laid.segments[2].outline[0].east.y - 2) < 1e-6)
  assert.ok(Math.abs(laid.segments[2].outline[0].west.y + 2) < 1e-6)
})
