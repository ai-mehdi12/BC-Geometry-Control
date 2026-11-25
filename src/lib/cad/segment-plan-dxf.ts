import { referencesEqual } from "@/lib/geometry/casting-reference"
import { placeOnAlignment } from "@/lib/geometry/span"

/** Approved segment-plan geometry, as already calculated for the Segment tab. */
export type SegmentPlanPoint = { x: number; y: number }
export type SegmentPlanSample = {
  center?: SegmentPlanPoint | null
  east?: SegmentPlanPoint | null
  west?: SegmentPlanPoint | null
  z?: number | null
  /** Casting reference node. The DXF marks it without moving the center point. */
  first?: boolean
}
export type SegmentPlanLayout = {
  nodes?: Array<{ label?: string }>
  segments?: Array<{
    label?: string
    outline?: SegmentPlanSample[]
  }>
  joints?: SegmentPlanSample[]
  piers?: Array<{
    name?: string
    station?: number
    x?: number | null
    y?: number | null
    z?: number | null
  }>
}

export type SegmentPlanGroup = {
  endGap?: number | null
  finalLabel?: string | null
  segments?: Array<{ label?: string; length?: number }>
  references?: { first?: string[]; assign?: Record<string, string> } | null
}

export const SEGMENT_PLAN_LAYERS = [
  { name: "BC_CENTER", color: 5, description: "Bridge centerline" },
  { name: "BC_EAST", color: 3, description: "East deck boundary" },
  { name: "BC_WEST", color: 4, description: "West deck boundary" },
  { name: "SEGMENT_LINES", color: 1, description: "Transverse segment boundary lines" },
  { name: "CONTROL_POINTS", color: 2, description: "Center, East, and West control points" },
  { name: "PIER_CENTER", color: 6, description: "Pier centerlines" },
  { name: "LABELS", color: 7, description: "Pier and segment labels" },
  { name: "FIRST_REFERENCE", color: 30, description: "Nodes checked as First casting references" },
] as const

export const SEGMENT_PLAN_APPLY_MESSAGE = "Click Apply before exporting. Unapproved segment edits are not included in the DXF."
export const SEGMENT_PLAN_EMPTY_MESSAGE = "Apply the alignment before exporting the segment plan."
export const SEGMENT_PLAN_INVALID_MESSAGE = "The approved segment plan has a coordinate that is not a finite number. The DXF was not created."

const TEXT_HEIGHT = 1.2

type Xy = { x: number; y: number }

function finitePoint(point: { x?: number; y?: number } | null | undefined): point is Xy {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y)
}

function dxfCoord(value: number) {
  const text = value.toFixed(12).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "")
  return text === "-0" ? "0" : text
}

function dxfText(value: string) {
  return String(value || "").replace(/[\u0000-\u001f]/g, " ").trim()
}

function filePart(value: string) {
  const cleaned = String(value || "").trim().replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "")
  return cleaned || "X"
}

function gapOf(group: SegmentPlanGroup | undefined) {
  if (group && group.endGap != null && Number.isFinite(Number(group.endGap))) return Number(group.endGap)
  return 0
}

/** True when End Gap, segment lengths, or labels differ from the approved BCM records. The selected BCM index is not an edit. */
export function segmentPlanInputsDiffer(
  draft: Record<string, SegmentPlanGroup | undefined>,
  approved: Record<string, SegmentPlanGroup | undefined>,
) {
  const keys = new Set([...Object.keys(draft), ...Object.keys(approved)])
  for (const key of keys) {
    const left = draft[key]
    const right = approved[key]
    if (!left || !right) return true
    if (gapOf(left) !== gapOf(right)) return true
    if (dxfText(String(left.finalLabel || "")) !== dxfText(String(right.finalLabel || ""))) return true
    if (!referencesEqual(left.references, right.references)) return true
    const a = left.segments || []
    const b = right.segments || []
    if (a.length !== b.length) return true
    for (let index = 0; index < a.length; index++) {
      if (String(a[index]?.label ?? "") !== String(b[index]?.label ?? "")) return true
      if (Number(a[index]?.length) !== Number(b[index]?.length)) return true
    }
  }
  return false
}

export function segmentPlanHasGeometry(layout: SegmentPlanLayout) {
  return (layout.joints || []).some((joint) => finitePoint(joint.center) && finitePoint(joint.east) && finitePoint(joint.west))
}

export function segmentPlanExportBlock(hasGeometry: boolean, inputsDiffer: boolean) {
  if (!hasGeometry) return SEGMENT_PLAN_EMPTY_MESSAGE
  if (inputsDiffer) return SEGMENT_PLAN_APPLY_MESSAGE
  return ""
}

export function segmentPlanFileName(projectName: string, packageName: string, layout: SegmentPlanLayout) {
  const piers = layout.piers || []
  const start = piers[0]?.name || "start"
  const end = piers[piers.length - 1]?.name || "end"
  return `${filePart(projectName)}_${filePart(packageName)}_${filePart(start)}_${filePart(end)}_SegmentPlan.dxf`
}

/** AutoCAD reads a group code as a 3-character, right-justified field. */
class DxfWriter {
  private lines: string[] = []
  private handle = 0x100

  nextHandle() {
    const value = this.handle.toString(16).toUpperCase()
    this.handle += 1
    return value
  }

  pair(code: number, value: string | number) {
    this.lines.push(String(code).padStart(3, " "), String(value))
  }

  serialize() {
    const seed = this.handle.toString(16).toUpperCase()
    return `${this.lines.join("\r\n").replace("__HANDSEED__", seed)}\r\n`
  }
}

function openTable(dxf: DxfWriter, name: string, count: number) {
  const handle = dxf.nextHandle()
  dxf.pair(0, "TABLE")
  dxf.pair(2, name)
  dxf.pair(5, handle)
  dxf.pair(330, "0")
  dxf.pair(100, "AcDbSymbolTable")
  dxf.pair(70, count)
  return handle
}

function closeTable(dxf: DxfWriter) {
  dxf.pair(0, "ENDTAB")
}

function symbol(dxf: DxfWriter, type: string, owner: string, subclass: string, name: string) {
  const handle = dxf.nextHandle()
  dxf.pair(0, type)
  dxf.pair(type === "DIMSTYLE" ? 105 : 5, handle)
  dxf.pair(330, owner)
  dxf.pair(100, "AcDbSymbolTableRecord")
  dxf.pair(100, subclass)
  dxf.pair(2, name)
  return handle
}

function addLinetype(dxf: DxfWriter, owner: string, name: string, description: string) {
  symbol(dxf, "LTYPE", owner, "AcDbLinetypeTableRecord", name)
  dxf.pair(70, 0)
  dxf.pair(3, description)
  dxf.pair(72, 65)
  dxf.pair(73, 0)
  dxf.pair(40, "0.0")
}

function addViewport(dxf: DxfWriter, owner: string) {
  symbol(dxf, "VPORT", owner, "AcDbViewportTableRecord", "*ACTIVE")
  dxf.pair(70, 0)
  const corners = [
    [10, "0.0"],
    [20, "0.0"],
    [11, "1.0"],
    [21, "1.0"],
    [12, "0.0"],
    [22, "0.0"],
    [13, "0.0"],
    [23, "0.0"],
    [14, "10.0"],
    [24, "10.0"],
    [15, "10.0"],
    [25, "10.0"],
    [16, "0.0"],
    [26, "0.0"],
    [36, "1.0"],
    [17, "0.0"],
    [27, "0.0"],
    [37, "0.0"],
  ] as const
  for (const [code, value] of corners) dxf.pair(code, value)
  dxf.pair(40, "100.0")
  dxf.pair(41, "1.5")
  dxf.pair(42, "50.0")
  dxf.pair(43, "0.0")
  dxf.pair(44, "0.0")
  dxf.pair(50, "0.0")
  dxf.pair(51, "0.0")
  dxf.pair(71, 0)
  dxf.pair(72, 100)
  dxf.pair(73, 1)
  dxf.pair(74, 3)
  dxf.pair(75, 0)
  dxf.pair(76, 0)
  dxf.pair(77, 0)
  dxf.pair(78, 0)
}

function addBlock(dxf: DxfWriter, owner: string, name: string) {
  dxf.pair(0, "BLOCK")
  dxf.pair(5, dxf.nextHandle())
  dxf.pair(330, owner)
  dxf.pair(100, "AcDbEntity")
  dxf.pair(8, "0")
  dxf.pair(100, "AcDbBlockBegin")
  dxf.pair(2, name)
  dxf.pair(70, 0)
  dxf.pair(10, "0.0")
  dxf.pair(20, "0.0")
  dxf.pair(30, "0.0")
  dxf.pair(3, name)
  dxf.pair(0, "ENDBLK")
  dxf.pair(5, dxf.nextHandle())
  dxf.pair(330, owner)
  dxf.pair(100, "AcDbEntity")
  dxf.pair(8, "0")
  dxf.pair(100, "AcDbBlockEnd")
}

function startEntity(dxf: DxfWriter, type: string, layer: string, subclass: string, owner: string) {
  dxf.pair(0, type)
  dxf.pair(5, dxf.nextHandle())
  dxf.pair(330, owner)
  dxf.pair(100, "AcDbEntity")
  dxf.pair(8, layer)
  dxf.pair(100, subclass)
}

function addPolyline(dxf: DxfWriter, layer: string, points: Xy[], owner: string) {
  if (points.length < 2) return
  startEntity(dxf, "LWPOLYLINE", layer, "AcDbPolyline", owner)
  dxf.pair(90, points.length)
  dxf.pair(70, 0)
  dxf.pair(43, "0.0")
  for (const point of points) {
    dxf.pair(10, dxfCoord(point.x))
    dxf.pair(20, dxfCoord(point.y))
  }
}

function addLine(dxf: DxfWriter, layer: string, a: Xy, b: Xy, owner: string, za?: number | null, zb?: number | null) {
  startEntity(dxf, "LINE", layer, "AcDbLine", owner)
  dxf.pair(10, dxfCoord(a.x))
  dxf.pair(20, dxfCoord(a.y))
  if (za != null && Number.isFinite(za)) dxf.pair(30, dxfCoord(za))
  dxf.pair(11, dxfCoord(b.x))
  dxf.pair(21, dxfCoord(b.y))
  if (zb != null && Number.isFinite(zb)) dxf.pair(31, dxfCoord(zb))
}

function addPoint(dxf: DxfWriter, point: Xy, owner: string, z?: number | null, layer = "CONTROL_POINTS") {
  startEntity(dxf, "POINT", layer, "AcDbPoint", owner)
  dxf.pair(10, dxfCoord(point.x))
  dxf.pair(20, dxfCoord(point.y))
  if (z != null && Number.isFinite(z)) dxf.pair(30, dxfCoord(z))
}

function addText(dxf: DxfWriter, text: string, at: Xy, owner: string, height = TEXT_HEIGHT) {
  const value = dxfText(text)
  if (!value) return
  startEntity(dxf, "TEXT", "LABELS", "AcDbText", owner)
  dxf.pair(10, dxfCoord(at.x))
  dxf.pair(20, dxfCoord(at.y))
  dxf.pair(30, "0.0")
  dxf.pair(40, dxfCoord(height))
  dxf.pair(1, value)
  dxf.pair(50, "0.0")
  dxf.pair(41, "1.0")
  dxf.pair(7, "STANDARD")
  dxf.pair(71, 0)
  dxf.pair(72, 0)
  dxf.pair(11, dxfCoord(at.x))
  dxf.pair(21, dxfCoord(at.y))
  dxf.pair(31, "0.0")
  dxf.pair(100, "AcDbText")
  dxf.pair(73, 0)
}

function offsetToward(from: Xy, toward: Xy, distance: number): Xy {
  const dx = toward.x - from.x
  const dy = toward.y - from.y
  const length = Math.hypot(dx, dy)
  if (length < 1e-9) return { x: from.x, y: from.y + distance }
  return { x: from.x + (dx / length) * distance, y: from.y + (dy / length) * distance }
}

function runs(layout: SegmentPlanLayout, side: "center" | "east" | "west") {
  const result: Xy[][] = []
  let run: Xy[] = []
  const flush = () => {
    if (run.length >= 2) result.push(run)
    run = []
  }
  for (const segment of layout.segments || []) {
    const samples = segment.outline || []
    if (samples.length < 2) {
      flush()
      continue
    }
    for (const sample of samples) {
      const point = sample[side]
      if (!finitePoint(point)) {
        flush()
        continue
      }
      const last = run[run.length - 1]
      if (last && Math.hypot(last.x - point.x, last.y - point.y) < 1e-9) continue
      run.push({ x: point.x, y: point.y })
    }
  }
  flush()
  return result
}

function pierEnds(geom: unknown, station: number, offset: number) {
  const half = Math.abs(offset) > 1e-6 ? offset : 1
  const east = placeOnAlignment(geom as never, station, half) as Xy | null
  const west = placeOnAlignment(geom as never, station, -half) as Xy | null
  if (!finitePoint(east) || !finitePoint(west)) return null
  return { east, west }
}

function missingRequiredPoint(point: { x?: number; y?: number } | null | undefined) {
  return !finitePoint(point)
}

/** Rejects NaN, Infinity, and a required point that is missing. Never substitutes zero. */
function planCoordinateError(layout: SegmentPlanLayout, geom: unknown, offset: number) {
  for (const joint of layout.joints || []) {
    if (missingRequiredPoint(joint.center) || missingRequiredPoint(joint.east) || missingRequiredPoint(joint.west)) return SEGMENT_PLAN_INVALID_MESSAGE
    if (joint.z != null && !Number.isFinite(joint.z)) return SEGMENT_PLAN_INVALID_MESSAGE
  }
  for (const segment of layout.segments || []) {
    for (const sample of segment.outline || []) {
      if (missingRequiredPoint(sample.center) || missingRequiredPoint(sample.east) || missingRequiredPoint(sample.west)) return SEGMENT_PLAN_INVALID_MESSAGE
      if (sample.z != null && !Number.isFinite(sample.z)) return SEGMENT_PLAN_INVALID_MESSAGE
    }
  }
  for (const pier of layout.piers || []) {
    if (pier.x != null || pier.y != null) {
      if (pier.x == null || pier.y == null || !Number.isFinite(pier.x) || !Number.isFinite(pier.y)) return SEGMENT_PLAN_INVALID_MESSAGE
    }
    if (pier.z != null && !Number.isFinite(pier.z)) return SEGMENT_PLAN_INVALID_MESSAGE
    const station = Number(pier.station)
    if (geom && Number.isFinite(station) && !pierEnds(geom, station, offset)) return SEGMENT_PLAN_INVALID_MESSAGE
  }
  return ""
}

function dxfPairs(text: string) {
  if (text.includes("\n") && text.split("\r\n").some((line) => line.includes("\n"))) return null
  const lines = text.split("\r\n")
  if (lines.at(-1) !== "") return null
  lines.pop()
  if (lines.length % 2 !== 0) return null
  const pairs: Array<{ code: number; value: string }> = []
  for (let index = 0; index < lines.length; index += 2) {
    if (lines[index].length !== 3 || !/^ {0,2}\d{1,3}$/.test(lines[index])) return null
    pairs.push({ code: Number(lines[index].trim()), value: lines[index + 1] })
  }
  return pairs
}

/** Confirms the written file has the sections and entity records AutoCAD 2000 requires. */
function dxfStructureError(text: string) {
  const pairs = dxfPairs(text)
  if (!pairs) return "The DXF group codes are incomplete, so the file was not created."
  const sections: string[] = []
  for (let index = 0; index < pairs.length; index++) {
    if (pairs[index].code === 0 && pairs[index].value === "SECTION" && pairs[index + 1]?.code === 2) sections.push(pairs[index + 1].value)
  }
  const expected = ["HEADER", "CLASSES", "TABLES", "BLOCKS", "ENTITIES", "OBJECTS"]
  if (sections.join(",") !== expected.join(",")) return "The DXF is missing a required section, so the file was not created."
  if (pairs.at(-1)?.value !== "EOF") return "The DXF is missing the EOF marker, so the file was not created."
  const handles = new Set<string>()
  let handseed = 0
  let inEntities = false
  for (let index = 0; index < pairs.length; index++) {
    const pair = pairs[index]
    if (pair.code === 0 && pair.value === "SECTION") inEntities = pairs[index + 1]?.value === "ENTITIES"
    if (pair.code === 0 && pair.value === "ENDSEC") inEntities = false
    if ((pair.code === 5 || pair.code === 105) && pairs[index - 1]?.value !== "$HANDSEED") {
      if (handles.has(pair.value)) return "The DXF repeats a handle, so the file was not created."
      handles.add(pair.value)
    }
    if (pair.code === 9 && pair.value === "$HANDSEED") handseed = Number.parseInt(pairs[index + 1]?.value || "", 16)
    if (!inEntities || pair.code !== 0) continue
    if (!["LWPOLYLINE", "LINE", "POINT", "TEXT"].includes(pair.value)) continue
    const body: Array<{ code: number; value: string }> = []
    for (let cursor = index + 1; cursor < pairs.length && pairs[cursor].code !== 0; cursor++) body.push(pairs[cursor])
    const subclasses = body.filter((item) => item.code === 100).map((item) => item.value)
    const needed = pair.value === "LWPOLYLINE" ? "AcDbPolyline" : pair.value === "LINE" ? "AcDbLine" : pair.value === "POINT" ? "AcDbPoint" : "AcDbText"
    if (!subclasses.includes("AcDbEntity") || !subclasses.includes(needed)) return "A DXF entity is missing its AutoCAD 2000 subclass record, so the file was not created."
    if (!body.some((item) => item.code === 5)) return "A DXF entity is missing its handle, so the file was not created."
    if (pair.value === "LWPOLYLINE") {
      const count = Number(body.find((item) => item.code === 90)?.value)
      const vertices = body.filter((item) => item.code === 10).length
      if (!Number.isInteger(count) || count !== vertices || count < 2) return "A DXF polyline vertex count does not match its vertices, so the file was not created."
    }
  }
  const highest = [...handles].reduce((max, handle) => Math.max(max, Number.parseInt(handle, 16)), 0)
  if (!Number.isFinite(handseed) || handseed <= highest) return "The DXF handle seed is incomplete, so the file was not created."
  if (text.includes("NaN") || text.includes("Infinity")) return SEGMENT_PLAN_INVALID_MESSAGE
  return ""
}

/**
 * AutoCAD 2000 DXF of the approved Segment plan.
 * Coordinates are the layout's global metres. Nothing is shifted to a local origin.
 */
export function segmentPlanDxf(options: {
  projectName: string
  packageName: string
  layout: SegmentPlanLayout
  geom?: unknown
  offset?: number
}): { filename: string; text: string; error?: string } {
  const filename = segmentPlanFileName(options.projectName, options.packageName, options.layout)
  const offset = Number(options.offset) || 0
  const problem = planCoordinateError(options.layout, options.geom, offset)
  if (problem) return { filename, text: "", error: problem }

  try {
    const text = writeSegmentPlan(options.layout, options.geom, offset)
    const structure = dxfStructureError(text)
    if (structure) return { filename, text: "", error: structure }
    return { filename, text }
  } catch {
    return { filename, text: "", error: SEGMENT_PLAN_INVALID_MESSAGE }
  }
}

function writeSegmentPlan(layout: SegmentPlanLayout, geom: unknown, offset: number) {
  const dxf = new DxfWriter()
  dxf.pair(0, "SECTION")
  dxf.pair(2, "HEADER")
  dxf.pair(9, "$ACADVER")
  dxf.pair(1, "AC1015")
  dxf.pair(9, "$INSUNITS")
  dxf.pair(70, 6)
  dxf.pair(9, "$MEASUREMENT")
  dxf.pair(70, 1)
  dxf.pair(9, "$DWGCODEPAGE")
  dxf.pair(3, "ANSI_1252")
  dxf.pair(9, "$HANDSEED")
  dxf.pair(5, "__HANDSEED__")
  dxf.pair(0, "ENDSEC")

  dxf.pair(0, "SECTION")
  dxf.pair(2, "CLASSES")
  dxf.pair(0, "ENDSEC")

  dxf.pair(0, "SECTION")
  dxf.pair(2, "TABLES")

  const viewport = openTable(dxf, "VPORT", 1)
  addViewport(dxf, viewport)
  closeTable(dxf)

  const linetype = openTable(dxf, "LTYPE", 3)
  addLinetype(dxf, linetype, "BYBLOCK", "ByBlock")
  addLinetype(dxf, linetype, "BYLAYER", "ByLayer")
  addLinetype(dxf, linetype, "CONTINUOUS", "Solid line")
  closeTable(dxf)

  const layerTable = openTable(dxf, "LAYER", SEGMENT_PLAN_LAYERS.length + 1)
  const addLayer = (name: string, color: number) => {
    symbol(dxf, "LAYER", layerTable, "AcDbLayerTableRecord", name)
    dxf.pair(70, 0)
    dxf.pair(62, color)
    dxf.pair(6, "CONTINUOUS")
  }
  addLayer("0", 7)
  for (const layer of SEGMENT_PLAN_LAYERS) addLayer(layer.name, layer.color)
  closeTable(dxf)

  const style = openTable(dxf, "STYLE", 1)
  symbol(dxf, "STYLE", style, "AcDbTextStyleTableRecord", "STANDARD")
  dxf.pair(70, 0)
  dxf.pair(40, "0.0")
  dxf.pair(41, "1.0")
  dxf.pair(50, "0.0")
  dxf.pair(71, 0)
  dxf.pair(42, "2.5")
  dxf.pair(3, "txt")
  closeTable(dxf)

  openTable(dxf, "VIEW", 0)
  closeTable(dxf)
  openTable(dxf, "UCS", 0)
  closeTable(dxf)

  const app = openTable(dxf, "APPID", 1)
  symbol(dxf, "APPID", app, "AcDbRegAppTableRecord", "ACAD")
  dxf.pair(70, 0)
  closeTable(dxf)

  const dimstyle = openTable(dxf, "DIMSTYLE", 1)
  dxf.pair(100, "AcDbDimStyleTable")
  dxf.pair(71, 0)
  symbol(dxf, "DIMSTYLE", dimstyle, "AcDbDimStyleTableRecord", "STANDARD")
  dxf.pair(70, 0)
  closeTable(dxf)

  const blocks = openTable(dxf, "BLOCK_RECORD", 2)
  const modelSpace = symbol(dxf, "BLOCK_RECORD", blocks, "AcDbBlockTableRecord", "*MODEL_SPACE")
  const paperSpace = symbol(dxf, "BLOCK_RECORD", blocks, "AcDbBlockTableRecord", "*PAPER_SPACE")
  closeTable(dxf)
  dxf.pair(0, "ENDSEC")

  dxf.pair(0, "SECTION")
  dxf.pair(2, "BLOCKS")
  addBlock(dxf, modelSpace, "*MODEL_SPACE")
  addBlock(dxf, paperSpace, "*PAPER_SPACE")
  dxf.pair(0, "ENDSEC")

  dxf.pair(0, "SECTION")
  dxf.pair(2, "ENTITIES")
  for (const run of runs(layout, "center")) addPolyline(dxf, "BC_CENTER", run, modelSpace)
  for (const run of runs(layout, "east")) addPolyline(dxf, "BC_EAST", run, modelSpace)
  for (const run of runs(layout, "west")) addPolyline(dxf, "BC_WEST", run, modelSpace)

  for (const joint of layout.joints || []) {
    if (!finitePoint(joint.west) || !finitePoint(joint.east) || !finitePoint(joint.center)) continue
    const z = joint.z != null && Number.isFinite(joint.z) ? joint.z : null
    addLine(dxf, "SEGMENT_LINES", joint.west, joint.east, modelSpace, z, z)
    addPoint(dxf, joint.center, modelSpace, z)
    addPoint(dxf, joint.east, modelSpace, z)
    addPoint(dxf, joint.west, modelSpace, z)
    if (joint.first) addPoint(dxf, joint.center, modelSpace, z, "FIRST_REFERENCE")
  }

  for (const pier of layout.piers || []) {
    const station = Number(pier.station)
    const ends = geom && Number.isFinite(station) ? pierEnds(geom, station, offset) : null
    if (ends) addLine(dxf, "PIER_CENTER", ends.west, ends.east, modelSpace, pier.z, pier.z)
    const marked = finitePoint({ x: pier.x ?? NaN, y: pier.y ?? NaN }) ? { x: Number(pier.x), y: Number(pier.y) + TEXT_HEIGHT } : null
    const at = ends
      ? offsetToward(ends.west, ends.east, Math.hypot(ends.east.x - ends.west.x, ends.east.y - ends.west.y) + 1.5)
      : marked
    if (at) addText(dxf, String(pier.name || ""), at, modelSpace)
  }

  const nodes = layout.nodes || []
  const joints = layout.joints || []
  for (let index = 0; index < joints.length; index++) {
    const joint = joints[index]
    if (!finitePoint(joint?.center)) continue
    const nodeLabel = nodes[index]?.label
    const label = nodeLabel != null && String(nodeLabel).trim() ? String(nodeLabel) : String(layout.segments?.[index]?.label || "")
    if (!label.trim()) continue
    const at = finitePoint(joint.east) ? offsetToward(joint.center, joint.east, 1.5) : joint.center
    addText(dxf, label, at, modelSpace, TEXT_HEIGHT * 0.5)
  }
  dxf.pair(0, "ENDSEC")

  const root = dxf.nextHandle()
  const groups = dxf.nextHandle()
  dxf.pair(0, "SECTION")
  dxf.pair(2, "OBJECTS")
  dxf.pair(0, "DICTIONARY")
  dxf.pair(5, root)
  dxf.pair(330, "0")
  dxf.pair(100, "AcDbDictionary")
  dxf.pair(281, 1)
  dxf.pair(3, "ACAD_GROUP")
  dxf.pair(350, groups)
  dxf.pair(0, "DICTIONARY")
  dxf.pair(5, groups)
  dxf.pair(330, root)
  dxf.pair(100, "AcDbDictionary")
  dxf.pair(281, 1)
  dxf.pair(0, "ENDSEC")
  dxf.pair(0, "EOF")
  return dxf.serialize()
}

export function downloadSegmentPlan(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/dxf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
