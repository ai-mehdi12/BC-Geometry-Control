import assert from "node:assert/strict"
import fs from "node:fs"
import test from "node:test"
import DxfParser from "dxf-parser"
import {
  SEGMENT_PLAN_APPLY_MESSAGE,
  SEGMENT_PLAN_EMPTY_MESSAGE,
  SEGMENT_PLAN_INVALID_MESSAGE,
  SEGMENT_PLAN_LAYERS,
  segmentPlanDxf,
  segmentPlanExportBlock,
  segmentPlanFileName,
  segmentPlanHasGeometry,
  segmentPlanInputsDiffer,
} from "../src/lib/cad/segment-plan-dxf"
import { importDxf } from "../src/lib/geometry/dxf"
import { buildAlignment, pointAtStation } from "../src/lib/geometry/horizontal"
import { groupEndGap, layoutMethodB } from "../src/lib/geometry/method-b"
import { placeOnAlignment } from "../src/lib/geometry/span"
import { buildProfile } from "../src/lib/geometry/vertical"
import { applySaved, freshState, picture, segmentChanged } from "../src/lib/model"
import { sharedProjectPath } from "../src/lib/storage/shared-file"

function ip(x: number, y: number, r = 0) {
  return { x, y, r, l1: 0, l2: 0 }
}

function pairs(text: string) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  const out: Array<{ code: number; value: string }> = []
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number.parseInt(lines[index].trim(), 10)
    if (!Number.isFinite(code)) continue
    out.push({ code, value: lines[index + 1].trim() })
  }
  return out
}

type Entity = {
  type: string
  layer: string
  x?: number
  y?: number
  z?: number
  x2?: number
  y2?: number
  text?: string
  height?: number
  vertices?: Array<{ x: number; y: number }>
}

function entities(text: string) {
  const found: Entity[] = []
  let current: Entity | null = null
  const flush = () => {
    if (current && current.type !== "SECTION" && current.type !== "ENDSEC" && current.type !== "EOF" && current.type !== "TABLE" && current.type !== "ENDTAB") {
      found.push(current)
    }
    current = null
  }
  for (const pair of pairs(text)) {
    if (pair.code === 0) {
      flush()
      current = { type: pair.value, layer: "0", vertices: pair.value === "LWPOLYLINE" ? [] : undefined }
      continue
    }
    if (!current) continue
    if (pair.code === 8) current.layer = pair.value
    if (pair.code === 1 && current.type === "TEXT") current.text = pair.value
    if (pair.code === 40 && current.type === "TEXT") current.height = Number(pair.value)
    if (current.type === "POINT" || current.type === "TEXT") {
      if (pair.code === 10) current.x = Number(pair.value)
      if (pair.code === 20) current.y = Number(pair.value)
      if (pair.code === 30) current.z = Number(pair.value)
    }
    if (current.type === "LINE") {
      if (pair.code === 10) current.x = Number(pair.value)
      if (pair.code === 20) current.y = Number(pair.value)
      if (pair.code === 11) current.x2 = Number(pair.value)
      if (pair.code === 21) current.y2 = Number(pair.value)
    }
    if (current.type === "LWPOLYLINE") {
      if (pair.code === 10) current.vertices?.push({ x: Number(pair.value), y: 0 })
      if (pair.code === 20 && current.vertices?.length) current.vertices[current.vertices.length - 1].y = Number(pair.value)
    }
  }
  flush()
  return found
}

function near(a: { x: number; y: number }, b: { x: number; y: number }, tolerance = 1e-6) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolerance
}

function straight(originX = 0, originY = 0) {
  return buildAlignment([ip(originX, originY), ip(originX + 200, originY)])
}

function layoutAt(originX: number, originY: number, gap: number, lengths: number[], labels: string[], finalLabel = "") {
  const total = lengths.reduce((sum, length) => sum + length, 0)
  const geom = straight(originX, originY)
  const profile = buildProfile([
    { station: 0, level: 30, lvc: 0 },
    { station: 200, level: 32, lvc: 0 },
  ])
  const laid = layoutMethodB({
    piers: [
      { name: "P1170", station: 0, km: 0 },
      { name: "P1171", station: total / 3, km: total / 3 },
      { name: "P1172", station: (2 * total) / 3, km: (2 * total) / 3 },
      { name: "P1173", station: total, km: total },
    ],
    gap,
    segments: lengths.map((length, index) => ({ label: labels[index] || `S${index + 1}`, length })),
    offset: 1.8,
    geom,
    profile,
    finalLabel,
  })
  return { geom, laid }
}

test("A a segment plan export is an AutoCAD 2000 DXF in metres", () => {
  const { geom, laid } = layoutAt(515846.8555, 1573374.1383, 0, [30, 30, 30], ["S01", "S02", "S03"], "END-P1173")
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1170_P1218", layout: laid, geom, offset: 1.8 })
  assert.equal(file.filename, "VIA06_P1170_P1218_P1170_P1173_SegmentPlan.dxf")
  assert.equal(file.error, undefined)
  assert.match(file.text, /^ {2}0\r\nSECTION\r\n {2}2\r\nHEADER/)
  assert.match(file.text, /\$ACADVER\r\n {2}1\r\nAC1015/)
  assert.match(file.text, /\$INSUNITS\r\n {1,2}70\r\n6/)
  assert.equal(file.text.endsWith("EOF\r\n"), true)
  for (const layer of SEGMENT_PLAN_LAYERS) assert.match(file.text, new RegExp(`\\r\\n {2}2\\r\\n${layer.name}\\r\\n`))
  const drawn = entities(file.text).filter((entity) => entity.type === "LWPOLYLINE" || entity.type === "LINE" || entity.type === "POINT" || entity.type === "TEXT")
  assert.ok(drawn.length > 0)
  assert.ok(drawn.every((entity) => entity.type !== "IMAGE"))
})

test("B exported control points keep the approved global coordinates", () => {
  const { geom, laid } = layoutAt(515846.8555, 1573374.1383, 0, [30, 30, 30], ["S01", "S02", "S03"])
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1170_P1218", layout: laid, geom, offset: 1.8 })
  const points = entities(file.text).filter((entity) => entity.type === "POINT" && entity.layer === "CONTROL_POINTS")
  for (const joint of laid.joints) {
    for (const point of [joint.center, joint.east, joint.west]) {
      assert.ok(points.some((entity) => near(entity as { x: number; y: number }, point)))
    }
    assert.ok(points.some((entity) => near(entity as { x: number; y: number }, joint.center) && Math.abs((entity.z ?? NaN) - joint.z) < 1e-6))
  }
  const first = laid.joints[0].center
  assert.ok(first.x > 1000)
  assert.ok(Math.abs(first.x - 515846.8555) < 1e-6)
  assert.ok(Math.abs(first.y - 1573374.1383) < 1e-6)
})

test("C every segment node exports its west-east boundary", () => {
  const { geom, laid } = layoutAt(0, 0, 0.05, [20, 25, 15], ["A", "B", "C"])
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  const lines = entities(file.text).filter((entity) => entity.type === "LINE" && entity.layer === "SEGMENT_LINES")
  assert.equal(lines.length, laid.joints.length)
  for (const joint of laid.joints) {
    assert.ok(lines.some((line) => near({ x: line.x || 0, y: line.y || 0 }, joint.west) && near({ x: line.x2 || 0, y: line.y2 || 0 }, joint.east)))
  }
})

test("D pier centerlines use the four approved pier stations", () => {
  const { geom, laid } = layoutAt(1000, 2000, 0.05, [30, 30, 30], ["S01", "S02", "S03"])
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  const lines = entities(file.text).filter((entity) => entity.type === "LINE" && entity.layer === "PIER_CENTER")
  assert.equal(lines.length, 4)
  for (const pier of laid.piers) {
    const east = placeOnAlignment(geom, pier.station, 1.8)
    const west = placeOnAlignment(geom, pier.station, -1.8)
    const center = placeOnAlignment(geom, pier.station, 0)
    const line = lines.find((item) => near({ x: item.x || 0, y: item.y || 0 }, west) && near({ x: item.x2 || 0, y: item.y2 || 0 }, east))
    assert.ok(line)
    assert.ok(near({ x: ((line?.x || 0) + (line?.x2 || 0)) / 2, y: ((line?.y || 0) + (line?.y2 || 0)) / 2 }, center))
    assert.ok(near(center, { x: pier.x, y: pier.y }))
  }
})

test("E a curved alignment is sampled on the curve", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, 200)])
  const laid = layoutMethodB({
    piers: [
      { name: "P1", station: 100 },
      { name: "P2", station: 130 },
      { name: "P3", station: 160 },
      { name: "P4", station: 180 },
    ],
    gap: 0.05,
    segments: [
      { label: "S01", length: 40 },
      { label: "S02", length: 40 },
    ],
    offset: 1.8,
    geom,
    profile: null,
    finalLabel: "LAST",
  })
  const file = segmentPlanDxf({ projectName: "Curve", packageName: "C1", layout: laid, geom, offset: 1.8 })
  const center = entities(file.text).find((entity) => entity.type === "LWPOLYLINE" && entity.layer === "BC_CENTER")
  assert.ok(center && (center.vertices?.length || 0) > 4)
  const vertices = center?.vertices || []
  const mid = vertices[Math.floor(vertices.length / 2)]
  const chord = { x: (vertices[0].x + vertices[vertices.length - 1].x) / 2, y: (vertices[0].y + vertices[vertices.length - 1].y) / 2 }
  assert.ok(Math.hypot(mid.x - chord.x, mid.y - chord.y) > 0.5)
  const outline = laid.segments.flatMap((segment) => segment.outline.map((sample) => sample.center))
  assert.ok(outline.some((point) => near(point, mid)))
  const station = laid.joints[0].station
  const expected = pointAtStation(geom, station)
  assert.ok(near(vertices[0], expected))
})

test("F two projects export only their own coordinates", () => {
  const first = layoutAt(0, 0, 0, [40, 40, 40], ["S01", "S02", "S03"])
  const second = layoutAt(800000, 1500000, 0, [40, 40, 40], ["S01", "S02", "S03"])
  const a = segmentPlanDxf({ projectName: "VIA06", packageName: "P1170_P1218", layout: first.laid, geom: first.geom, offset: 1.8 })
  const b = segmentPlanDxf({ projectName: "VIA06", packageName: "P1219_P1250", layout: second.laid, geom: second.geom, offset: 1.8 })
  assert.notEqual(a.filename, b.filename)
  const points = (text: string) => entities(text).filter((entity) => entity.type === "POINT")
  const hit = (text: string, point: { x: number; y: number }) => points(text).some((entity) => near(entity as { x: number; y: number }, point))
  assert.equal(hit(a.text, second.laid.joints[0].center), false)
  assert.equal(hit(b.text, first.laid.joints[0].center), false)
  assert.equal(hit(a.text, first.laid.joints[0].center), true)
  assert.equal(hit(b.text, second.laid.joints[0].center), true)
})

test("G two BCM groups keep their own end gap and segment coordinates", () => {
  const narrow = layoutAt(0, 0, 0.05, [10, 10, 10], ["S01", "S02", "S03"])
  const wide = layoutAt(0, 500, 0.4, [12, 8, 16], ["A01", "A02", "A03"], "CUSTOM")
  const a = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: narrow.laid, geom: narrow.geom, offset: 1.8 })
  const b = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: wide.laid, geom: wide.geom, offset: 1.8 })
  const texts = (text: string) => entities(text).filter((entity) => entity.type === "TEXT").map((entity) => entity.text)
  assert.ok(texts(a.text).includes("S01"))
  assert.equal(texts(a.text).includes("CUSTOM"), false)
  assert.ok(texts(b.text).includes("CUSTOM"))
  assert.ok(Math.abs(narrow.laid.joints[0].center.x - wide.laid.joints[0].center.x) > 0.2)
  const pointOf = (text: string) => entities(text).find((entity) => entity.type === "POINT" && entity.layer === "CONTROL_POINTS")
  assert.ok(near(pointOf(a.text) as { x: number; y: number }, narrow.laid.joints[0].center))
  assert.equal(near(pointOf(b.text) as { x: number; y: number }, narrow.laid.joints[0].center), false)
})

test("H an unapplied segment edit blocks export of that edit", () => {
  const approved = freshState()
  const draft = {
    ...approved,
    segment: {
      ...approved.segment,
      byGroup: {
        "P1::P4": { edited: true, selected: 0, segments: [{ label: "S01", length: 12 }], endGap: 0.25, finalLabel: "" },
      },
    },
  }
  assert.equal(segmentChanged(draft, approved), true)
  assert.equal(segmentPlanInputsDiffer(draft.segment.byGroup, approved.segment.byGroup), true)
  assert.equal(segmentPlanExportBlock(true, true), SEGMENT_PLAN_APPLY_MESSAGE)
  const saved = layoutAt(0, 0, 0, [30, 30, 30], ["S01", "S02", "S03"])
  const edited = layoutAt(0, 0, 0.25, [12, 30, 30], ["S01", "S02", "S03"])
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: saved.laid, geom: saved.geom, offset: 1.8 })
  const points = entities(file.text).filter((entity) => entity.type === "POINT")
  assert.equal(points.some((entity) => near(entity as { x: number; y: number }, edited.laid.joints[0].center)), false)
  assert.equal(points.some((entity) => near(entity as { x: number; y: number }, saved.laid.joints[0].center)), true)
})

test("I the DXF coordinates do not depend on plan zoom or fit", () => {
  const { geom, laid } = layoutAt(20, 40, 0.05, [30, 30, 30], ["S01", "S02", "S03"])
  const zoomed = { scaleX: 0.02, scaleY: 4, panX: 800, panY: -40 }
  const first = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  const second = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8, ...zoomed })
  assert.equal(first.text, second.text)
  assert.equal(segmentPlanFileName("VIA07", "P9", laid), "VIA07_P9_P1170_P1173_SegmentPlan.dxf")
})

test("J re-importing the DXF keeps the exported coordinates and does not require saving them", () => {
  const { geom, laid } = layoutAt(4000, 7000, 0, [30, 30, 30], ["S01", "S02", "S03"])
  const before = JSON.stringify(laid.joints)
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  const imported = importDxf(file.text)
  assert.equal(JSON.stringify(laid.joints), before)
  assert.ok(imported.points.length >= 2)
  const drawn = entities(file.text).flatMap((entity) => {
    if (entity.type === "LWPOLYLINE") return entity.vertices || []
    if (entity.type === "LINE" || entity.type === "POINT") {
      const points = []
      if (Number.isFinite(entity.x) && Number.isFinite(entity.y)) points.push({ x: entity.x as number, y: entity.y as number })
      if (Number.isFinite(entity.x2) && Number.isFinite(entity.y2)) points.push({ x: entity.x2 as number, y: entity.y2 as number })
      return points
    }
    return []
  })
  assert.ok(imported.points.every((point) => drawn.some((vertex) => near(point, vertex, 1e-4))))
  const controls = laid.joints.flatMap((joint) => [joint.center, joint.east, joint.west])
  assert.ok(imported.points.some((point) => controls.some((control) => near(point, control, 1e-4))))
  assert.equal(file.text.includes("IMAGE"), false)
})

const REQUIRED_SECTIONS = ["HEADER", "CLASSES", "TABLES", "BLOCKS", "ENTITIES", "OBJECTS"]

/** Pair walker that does not use the DXF writer. It checks the file the way a CAD reader does. */
function auditDxf(text: string) {
  assert.equal(text.includes("\n") && text.split("\r\n").some((line) => line.includes("\n")), false)
  const lines = text.split("\r\n")
  assert.equal(lines.at(-1), "")
  lines.pop()
  assert.equal(lines.length % 2, 0)
  const pairs: Array<{ code: number; value: string }> = []
  for (let index = 0; index < lines.length; index += 2) {
    assert.equal(lines[index].length, 3)
    assert.match(lines[index], /^ {0,2}\d{1,3}$/)
    pairs.push({ code: Number(lines[index].trim()), value: lines[index + 1] })
  }
  const sections: string[] = []
  for (let index = 0; index < pairs.length; index++) {
    if (pairs[index].code === 0 && pairs[index].value === "SECTION") {
      assert.equal(pairs[index + 1]?.code, 2)
      sections.push(pairs[index + 1].value)
    }
  }
  assert.deepEqual(sections, REQUIRED_SECTIONS)
  assert.equal(pairs.at(-1)?.code, 0)
  assert.equal(pairs.at(-1)?.value, "EOF")
  const handles = new Set<string>()
  let inEntities = false
  const drawing: Entity[] = []
  for (let index = 0; index < pairs.length; index++) {
    const pair = pairs[index]
    if (pair.code === 0 && pair.value === "SECTION") inEntities = pairs[index + 1]?.value === "ENTITIES"
    if (pair.code === 0 && pair.value === "ENDSEC") inEntities = false
    if ((pair.code === 5 || pair.code === 105) && pairs[index - 1]?.value !== "$HANDSEED") {
      assert.equal(handles.has(pair.value), false)
      handles.add(pair.value)
    }
    if (!inEntities || pair.code !== 0 || !["LWPOLYLINE", "LINE", "POINT", "TEXT"].includes(pair.value)) continue
    const body: Array<{ code: number; value: string }> = []
    for (let cursor = index + 1; cursor < pairs.length && pairs[cursor].code !== 0; cursor++) body.push(pairs[cursor])
    const subclasses = body.filter((item) => item.code === 100).map((item) => item.value)
    assert.ok(subclasses.includes("AcDbEntity"))
    const needed = pair.value === "LWPOLYLINE" ? "AcDbPolyline" : pair.value === "LINE" ? "AcDbLine" : pair.value === "POINT" ? "AcDbPoint" : "AcDbText"
    assert.ok(subclasses.includes(needed))
    assert.ok(body.some((item) => item.code === 5 && item.value))
    assert.ok(body.some((item) => item.code === 8 && item.value))
    if (pair.value === "LWPOLYLINE") {
      const count = Number(body.find((item) => item.code === 90)?.value)
      assert.equal(count, body.filter((item) => item.code === 10).length)
      assert.ok(count >= 2)
    }
    drawing.push(entitiesFromBody(pair.value, body))
  }
  assert.equal(text.includes("NaN") || text.includes("Infinity"), false)
  for (const layer of ["0", ...SEGMENT_PLAN_LAYERS.map((layer) => layer.name)]) {
    assert.match(text, new RegExp(`\\r\\n {2}2\\r\\n${layer}\\r\\n`))
  }
  assert.match(text, /\r\n {2}2\r\nCONTINUOUS\r\n/)
  assert.match(text, /\r\n {2}2\r\nSTANDARD\r\n/)
  assert.match(text, /\r\n {2}2\r\n\*MODEL_SPACE\r\n/)
  assert.match(text, /\r\n {2}2\r\n\*PAPER_SPACE\r\n/)
  return drawing
}

function entitiesFromBody(type: string, body: Array<{ code: number; value: string }>): Entity {
  const entity: Entity = { type, layer: body.find((item) => item.code === 8)?.value || "", vertices: type === "LWPOLYLINE" ? [] : undefined }
  for (const pair of body) {
    if (pair.code === 1 && type === "TEXT") entity.text = pair.value
    if ((type === "POINT" || type === "TEXT") && pair.code === 10) entity.x = Number(pair.value)
    if ((type === "POINT" || type === "TEXT") && pair.code === 20) entity.y = Number(pair.value)
    if (type === "POINT" && pair.code === 30) entity.z = Number(pair.value)
    if (type === "LINE" && pair.code === 10) entity.x = Number(pair.value)
    if (type === "LINE" && pair.code === 20) entity.y = Number(pair.value)
    if (type === "LINE" && pair.code === 11) entity.x2 = Number(pair.value)
    if (type === "LINE" && pair.code === 21) entity.y2 = Number(pair.value)
    if (type === "LWPOLYLINE" && pair.code === 10) entity.vertices?.push({ x: Number(pair.value), y: 0 })
    if (type === "LWPOLYLINE" && pair.code === 20 && entity.vertices?.length) entity.vertices[entity.vertices.length - 1].y = Number(pair.value)
  }
  return entity
}

test("an empty segment plan is not exported", () => {
  const laid = layoutMethodB({
    piers: [{ name: "P1", station: 0 }, { name: "P2", station: 10 }],
    gap: 0,
    segments: [{ label: "S01", length: 10 }],
    geom: null,
    profile: null,
  })
  assert.equal(segmentPlanHasGeometry(laid), false)
  assert.equal(segmentPlanExportBlock(false, false), SEGMENT_PLAN_EMPTY_MESSAGE)
})

test("K the written DXF has the AutoCAD 2000 sections, subclasses, and layers", () => {
  const { geom, laid } = layoutAt(515846.8555, 1573374.1383, 0.05, [30, 30, 30], ["S01", "S02", "S03"], "END-P1173")
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1170_P1218", layout: laid, geom, offset: 1.8 })
  assert.equal(file.error, undefined)
  const drawing = auditDxf(file.text)
  assert.ok(drawing.some((entity) => entity.type === "LWPOLYLINE" && entity.layer === "BC_CENTER"))
  assert.ok(drawing.some((entity) => entity.type === "LWPOLYLINE" && entity.layer === "BC_EAST"))
  assert.ok(drawing.some((entity) => entity.type === "LWPOLYLINE" && entity.layer === "BC_WEST"))
  assert.equal(drawing.filter((entity) => entity.type === "LINE" && entity.layer === "SEGMENT_LINES").length, laid.joints.length)
  assert.ok(drawing.some((entity) => entity.type === "POINT" && entity.layer === "CONTROL_POINTS"))
  assert.ok(drawing.some((entity) => entity.type === "LINE" && entity.layer === "PIER_CENTER"))
  assert.ok(drawing.some((entity) => entity.type === "TEXT" && entity.text === "END-P1173"))
})

test("L VIA06 P684 to P687 keeps the approved control points and segment boundaries", () => {
  const store = JSON.parse(fs.readFileSync(sharedProjectPath, "utf8")) as { projects?: Record<string, unknown> }
  const record = Object.values(store.projects || {}).find((item) => {
    const info = (item as { info?: { projectName?: string; packageName?: string } }).info
    return info?.projectName === "VIA06" && info?.packageName === "P684_P687"
  })
  const state = applySaved(record, freshState())
  assert.ok(state)
  let layout: ReturnType<typeof layoutMethodB> | null = null
  let geom: ReturnType<typeof picture>["appliedGeom"] = null
  for (let index = 0; index < 8; index++) {
    const view = picture({ ...state, segment: { ...state.segment, group: index } })
    const names = view.frame.piers.map((pier) => pier.name)
    if (names[0] !== "P684" || names[names.length - 1] !== "P687") continue
    geom = view.appliedGeom
    layout = layoutMethodB({
      piers: view.frame.piers,
      gap: groupEndGap(view.group),
      segments: view.segments,
      offset: Number(state.info.controlPointOffset) || 0,
      geom: view.appliedGeom,
      profile: view.appliedProfile,
      finalLabel: view.group.finalLabel,
    })
    break
  }
  assert.ok(layout)
  assert.ok(layout.joints.length > 4)
  const file = segmentPlanDxf({
    projectName: state.info.projectName,
    packageName: state.info.packageName,
    layout,
    geom,
    offset: Number(state.info.controlPointOffset) || 0,
  })
  assert.equal(file.error, undefined)
  assert.equal(file.filename, "VIA06_P684_P687_P684_P687_SegmentPlan.dxf")
  const parsed = new DxfParser().parseSync(file.text)
  assert.ok(parsed)
  assert.equal(parsed.header.$ACADVER, "AC1015")
  assert.equal(parsed.header.$INSUNITS, 6)
  assert.ok(parsed.blocks["*MODEL_SPACE"])
  assert.ok(parsed.blocks["*PAPER_SPACE"])
  for (const layer of SEGMENT_PLAN_LAYERS) assert.ok(parsed.tables.layer.layers[layer.name])
  const parsedPoints = parsed.entities.filter((entity) => entity.type === "POINT" && entity.layer === "CONTROL_POINTS")
  const parsedLines = parsed.entities.filter((entity) => entity.type === "LINE" && entity.layer === "SEGMENT_LINES")
  assert.equal(parsedLines.length, layout.joints.length)
  for (const joint of layout.joints) {
    for (const point of [joint.center, joint.east, joint.west]) {
      assert.ok(parsedPoints.some((entity) => "position" in entity && near(entity.position, point)))
    }
    assert.ok(parsedLines.some((entity) => {
      if (!("vertices" in entity) || entity.vertices.length < 2) return false
      return near(entity.vertices[0], joint.west) && near(entity.vertices[1], joint.east)
    }))
  }
  const parsedText = parsed.entities.filter((entity) => entity.type === "TEXT" && "text" in entity).map((entity) => ("text" in entity ? entity.text : ""))
  for (const pier of layout.piers) assert.ok(parsedText.includes(String(pier.name)))
  const centerline = parsed.entities.find((entity) => entity.type === "LWPOLYLINE" && entity.layer === "BC_CENTER" && "vertices" in entity)
  assert.ok(centerline && "vertices" in centerline && centerline.vertices.length >= 2)
  const drawing = auditDxf(file.text)
  const points = drawing.filter((entity) => entity.type === "POINT" && entity.layer === "CONTROL_POINTS")
  for (const joint of layout.joints) {
    for (const point of [joint.center, joint.east, joint.west]) {
      assert.ok(points.some((entity) => near(entity as { x: number; y: number }, point)))
    }
  }
  const boundaries = drawing.filter((entity) => entity.type === "LINE" && entity.layer === "SEGMENT_LINES")
  assert.equal(boundaries.length, layout.joints.length)
  for (const joint of layout.joints) {
    assert.ok(boundaries.some((line) => near({ x: line.x || 0, y: line.y || 0 }, joint.west) && near({ x: line.x2 || 0, y: line.y2 || 0 }, joint.east)))
  }
  const labels = drawing.filter((entity) => entity.type === "TEXT").map((entity) => entity.text)
  for (const pier of layout.piers) assert.ok(labels.includes(pier.name))
  for (const segment of layout.segments) assert.ok(labels.includes(segment.label))
  const finalLabel = layout.nodes[layout.nodes.length - 1]?.label
  if (finalLabel) assert.ok(labels.includes(finalLabel))
  assert.ok(drawing.some((entity) => entity.type === "LWPOLYLINE" && entity.layer === "BC_CENTER" && (entity.vertices?.length || 0) >= 2))
})

test("segment node labels sit on the node and use half the pier text height", () => {
  const { geom, laid } = layoutAt(1000, 2000, 0.05, [40, 50, 30], ["P2", "P2-M00", "P2-M01"], "P2-M02")
  const file = segmentPlanDxf({ projectName: "VIA06", packageName: "P1170_P1218", layout: laid, geom, offset: 1.8 })
  assert.equal(file.error, undefined)
  const texts = entities(file.text).filter((entity) => entity.type === "TEXT")
  const pierNames = new Set(laid.piers.map((pier) => pier.name))
  const pierText = texts.filter((entity) => pierNames.has(entity.text || ""))
  const nodeText = texts.filter((entity) => !pierNames.has(entity.text || ""))
  assert.equal(pierText.length, laid.piers.length)
  assert.equal(nodeText.length, laid.joints.length)
  for (const entity of pierText) assert.equal(entity.height, 1.2)
  for (const entity of nodeText) assert.equal(entity.height, 0.6)
  laid.joints.forEach((joint, index) => {
    const label = laid.nodes[index]?.label
    const entity = nodeText.find((item) => item.text === label)
    assert.ok(entity && joint.center && joint.east)
    const placed = {
      x: joint.center.x + ((joint.east.x - joint.center.x) / Math.hypot(joint.east.x - joint.center.x, joint.east.y - joint.center.y)) * 1.5,
      y: joint.center.y + ((joint.east.y - joint.center.y) / Math.hypot(joint.east.x - joint.center.x, joint.east.y - joint.center.y)) * 1.5,
    }
    assert.ok(near({ x: entity.x || 0, y: entity.y || 0 }, placed))
    const next = laid.joints[index + 1]
    if (!next?.center) return
    const midpoint = { x: (joint.center.x + next.center.x) / 2, y: (joint.center.y + next.center.y) / 2 }
    assert.ok(Math.hypot((entity.x || 0) - midpoint.x, (entity.y || 0) - midpoint.y) > 10)
  })
  const lines = entities(file.text).filter((entity) => entity.type === "LINE" && entity.layer === "SEGMENT_LINES")
  assert.equal(lines.length, laid.joints.length)
  for (const joint of laid.joints) {
    assert.ok(lines.some((line) => near({ x: line.x || 0, y: line.y || 0 }, joint.west) && near({ x: line.x2 || 0, y: line.y2 || 0 }, joint.east)))
  }
})

test("M a non-finite coordinate is reported and is not replaced with zero", () => {
  const { geom, laid } = layoutAt(10, 20, 0, [30, 30, 30], ["S01", "S02", "S03"])
  const center = laid.joints[0].center
  laid.joints[0].center = { ...center, x: Number.NaN }
  const nanFile = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  assert.equal(nanFile.error, SEGMENT_PLAN_INVALID_MESSAGE)
  assert.equal(nanFile.text, "")
  laid.joints[0].center = center
  laid.joints[1].east = { ...laid.joints[1].east, y: Number.POSITIVE_INFINITY }
  const infinite = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  assert.equal(infinite.error, SEGMENT_PLAN_INVALID_MESSAGE)
  assert.equal(infinite.text, "")
  laid.joints[1].east = null as unknown as typeof laid.joints[1].east
  const missing = segmentPlanDxf({ projectName: "VIA06", packageName: "P1", layout: laid, geom, offset: 1.8 })
  assert.equal(missing.error, SEGMENT_PLAN_INVALID_MESSAGE)
  assert.equal(missing.text, "")
})
