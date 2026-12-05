import { axisScale, intermediatePierMarks } from "./control-line-graph"

/** Schematic soffit depths. These are drawing proportions, not metres, and are never stored. */
export const SCHEMATIC_DEPTH = {
  end: 0.38,
  pier: 1,
  center: 0.48,
} as const

/** Short horizontal pier-table, as a fraction of the shorter span meeting that pier. */
const PIER_TABLE = 0.055

const SAME_STATION = 1e-4

export type ElevationDivision = {
  x: number
  labels: string[]
}

export type ElevationPierMark = {
  name: string
  x: number
  kind: "end" | "interior"
}

export type ElevationSpan = {
  label: string
  x0: number
  x1: number
}

export type SegmentElevationModel = {
  xMin: number
  xMax: number
  divisions: ElevationDivision[]
  piers: ElevationPierMark[]
  spans: ElevationSpan[]
  soffit: SoffitPiece[]
  /** The lower profile is a drawing. It is not a girder-depth calculation. */
  schematic: true
}

export type SegmentElevationInput = {
  nodes: { label?: string; x?: number }[]
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
}

/**
 * SVG X from an existing station.
 * x = origin + (X - Xmin) / (Xmax - Xmin) * width, via the shared axis scale.
 */
export function stationToSvg(x: number, xMin: number, xMax: number, origin: number, width: number) {
  return origin + axisScale(x, xMin, xMax, width)
}

/**
 * One division per station already stored on the segment nodes.
 * A repeated station keeps a single line and every distinct label at that station.
 */
export function elevationDivisions(nodes: { label?: string; x?: number }[]): ElevationDivision[] {
  const divisions: ElevationDivision[] = []
  for (const node of nodes || []) {
    const x = Number(node?.x)
    if (!Number.isFinite(x)) continue
    const label = String(node?.label || "").trim()
    const existing = divisions.find((item) => Math.abs(item.x - x) <= SAME_STATION)
    if (existing) {
      if (label && !existing.labels.includes(label)) existing.labels.push(label)
      continue
    }
    divisions.push({ x, labels: label ? [label] : [] })
  }
  divisions.sort((a, b) => a.x - b.x)
  return divisions
}

/**
 * Pier positions in the same local X as the segment nodes.
 * The first pier is the Method B origin. The last pier is the BCM length.
 * Piers between them use the existing intermediate-pier station difference.
 */
export function elevationPiers(
  piers: { name?: string; station?: number }[],
  direction: number,
  bcmLength: number,
): ElevationPierMark[] {
  const rows = (piers || []).filter((pier) => Number.isFinite(Number(pier.station)))
  if (!rows.length) return []
  const nameOf = (pier: { name?: string }) => String(pier.name || "").trim()
  if (rows.length === 1) return [{ name: nameOf(rows[0]), x: 0, kind: "end" }]
  const interior = intermediatePierMarks(rows, direction)
  const last = Number.isFinite(bcmLength) ? bcmLength : 0
  return [
    { name: nameOf(rows[0]), x: 0, kind: "end" },
    ...interior.map((pier) => ({ name: pier.name, x: pier.x, kind: "interior" as const })),
    { name: nameOf(rows[rows.length - 1]), x: last, kind: "end" },
  ]
}

/** Side, main, and side headings apply only to the four-pier balanced-cantilever frame. */
export function elevationSpans(piers: ElevationPierMark[]): ElevationSpan[] {
  if (piers.length !== 4) return []
  const labels = ["(SIDE SPAN)", "(MAIN SPAN)", "(SIDE SPAN)"]
  return labels.flatMap((label, index) => {
    const x0 = piers[index].x
    const x1 = piers[index + 1].x
    return x1 > x0 + SAME_STATION ? [{ label, x0, x1 }] : []
  })
}

export type SoffitPiece = {
  x0: number
  x1: number
  d0: number
  d1: number
  mode: "flat" | "ease"
}

function pierTableHalf(leftSpan: number, rightSpan: number) {
  if (!(leftSpan > 0) || !(rightSpan > 0)) return 0
  return Math.min(leftSpan, rightSpan) * PIER_TABLE
}

/**
 * Piecewise schematic soffit. Side spans ease from a shallow end to a short
 * horizontal pier table. A span between two interior piers eases down to a
 * shallow closure and back up. Depths are drawing proportions.
 */
export function soffitPieces(piers: ElevationPierMark[]): SoffitPiece[] {
  if (piers.length < 2) {
    const x = piers[0]?.x ?? 0
    return [{ x0: x, x1: x + 1, d0: SCHEMATIC_DEPTH.end, d1: SCHEMATIC_DEPTH.end, mode: "flat" }]
  }
  const half = piers.map((pier, index) => {
    if (pier.kind !== "interior" || index === 0 || index === piers.length - 1) return 0
    return pierTableHalf(pier.x - piers[index - 1].x, piers[index + 1].x - pier.x)
  })
  const pieces: SoffitPiece[] = []
  const add = (x0: number, x1: number, d0: number, d1: number, mode: SoffitPiece["mode"]) => {
    if (x1 > x0 + SAME_STATION) pieces.push({ x0, x1, d0, d1, mode })
  }
  for (let index = 0; index < piers.length - 1; index++) {
    const start = piers[index]
    const end = piers[index + 1]
    const startDepth = start.kind === "interior" ? SCHEMATIC_DEPTH.pier : SCHEMATIC_DEPTH.end
    const endDepth = end.kind === "interior" ? SCHEMATIC_DEPTH.pier : SCHEMATIC_DEPTH.end
    const left = start.x + half[index]
    const right = end.x - half[index + 1]
    if (start.kind === "interior") add(start.x, left, SCHEMATIC_DEPTH.pier, SCHEMATIC_DEPTH.pier, "flat")
    if (start.kind === "interior" && end.kind === "interior" && right > left) {
      const mid = (start.x + end.x) / 2
      add(left, mid, SCHEMATIC_DEPTH.pier, SCHEMATIC_DEPTH.center, "ease")
      add(mid, right, SCHEMATIC_DEPTH.center, SCHEMATIC_DEPTH.pier, "ease")
    } else {
      add(left, right, startDepth, endDepth, startDepth === endDepth ? "flat" : "ease")
    }
    if (end.kind === "interior") add(right, end.x, SCHEMATIC_DEPTH.pier, SCHEMATIC_DEPTH.pier, "flat")
  }
  return pieces
}

/** Schematic depth. An ease uses a cosine so the slope is flat where it meets a pier table. */
export function schematicDepth(x: number, pieces: SoffitPiece[]) {
  if (!pieces.length || !Number.isFinite(x)) return SCHEMATIC_DEPTH.end
  if (x <= pieces[0].x0) return pieces[0].d0
  const last = pieces[pieces.length - 1]
  if (x >= last.x1) return last.d1
  for (const piece of pieces) {
    if (x < piece.x0 || x > piece.x1) continue
    if (piece.mode === "flat" || !(piece.x1 > piece.x0)) return piece.d0
    const t = (x - piece.x0) / (piece.x1 - piece.x0)
    return piece.d0 + (piece.d1 - piece.d0) * ((1 - Math.cos(Math.PI * t)) / 2)
  }
  return last.d1
}

export function buildSegmentElevation(input: SegmentElevationInput): SegmentElevationModel {
  const divisions = elevationDivisions(input.nodes)
  const piers = elevationPiers(input.piers, input.direction, input.bcmLength)
  const xs = [...divisions.map((item) => item.x), ...piers.map((pier) => pier.x)].filter((value) => Number.isFinite(value))
  let xMin = xs.length ? Math.min(...xs) : 0
  let xMax = xs.length ? Math.max(...xs) : 1
  if (!(xMax > xMin)) {
    xMin -= 1
    xMax += 1
  }
  return {
    xMin,
    xMax,
    divisions,
    piers,
    spans: elevationSpans(piers),
    soffit: soffitPieces(piers),
    schematic: true,
  }
}

/**
 * A segment row owns the girder from its station to the next boundary.
 * The final boundary closes the last segment and has no segment of its own.
 * A station that does not move forward does not create another piece.
 */
export function elevationSegmentSpans(nodes: { x?: number | null }[]): { index: number; x0: number; x1: number }[] {
  const points: { index: number; x: number }[] = []
  for (let index = 0; index < (nodes || []).length; index++) {
    const value = nodes[index]?.x
    if (value == null) continue
    const x = Number(value)
    if (Number.isFinite(x)) points.push({ index, x })
  }
  const spans: { index: number; x0: number; x1: number }[] = []
  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index]
    const end = points[index + 1]
    if (end.x > start.x + SAME_STATION) spans.push({ index: start.index, x0: start.x, x1: end.x })
  }
  return spans
}

const FRAME = { width: 1100, left: 56, right: 56, deck: 46, slab: 3.5, depth: 30 }
const PLOT = FRAME.width - FRAME.left - FRAME.right

export type ElevationPoint = { x: number; y: number }

export type BridgeElevationFigure = {
  width: number
  height: number
  deckY: number
  girder: ElevationPoint[]
  slab: { x1: number; x2: number; y: number }
  divisions: { x: number; y1: number; y2: number; station: number; labels: string[] }[]
  piers: {
    outline: ElevationPoint[]
    name: string
    label: ElevationPoint
    centerline: { x: number; y1: number; y2: number }[]
  }[]
  spans: { label: string; x: number; y: number }[]
  /** Girder area of the segment that starts at `index`. */
  segments: { index: number; outline: ElevationPoint[] }[]
}

function pierOutline(cx: number, top: number, kind: "end" | "interior"): ElevationPoint[] {
  const end = kind === "end"
  const capTop = end ? 20 : 36
  const capBot = end ? 12 : 14
  const capH = end ? 8 : 13
  const shaftBot = end ? 16 : 15
  const shaftH = end ? 54 : 16
  const footW = end ? 30 : 24
  const footH = 5
  const y1 = top + capH
  const y2 = y1 + shaftH
  const y3 = y2 + footH
  const half = (width: number) => width / 2
  return [
    { x: cx - half(capTop), y: top },
    { x: cx + half(capTop), y: top },
    { x: cx + half(capBot), y: y1 },
    { x: cx + half(shaftBot), y: y2 },
    { x: cx + half(footW), y: y2 },
    { x: cx + half(footW), y: y3 },
    { x: cx - half(footW), y: y3 },
    { x: cx - half(footW), y: y2 },
    { x: cx - half(shaftBot), y: y2 },
    { x: cx - half(capBot), y: y1 },
  ]
}

function soffitStations(x0: number, x1: number, pieces: SoffitPiece[]) {
  const values = [x0, x1]
  const steps = 12
  for (let step = 1; step < steps; step++) values.push(x0 + ((x1 - x0) * step) / steps)
  for (const piece of pieces) {
    if (piece.x0 > x0 + SAME_STATION && piece.x0 < x1 - SAME_STATION) values.push(piece.x0)
    if (piece.x1 > x0 + SAME_STATION && piece.x1 < x1 - SAME_STATION) values.push(piece.x1)
  }
  values.sort((a, b) => a - b)
  return values.filter((value, index) => index === 0 || value - values[index - 1] > SAME_STATION)
}

/** The same elevation drawn on the Segment tab, in its viewBox coordinates. */
export function bridgeElevationFigure(input: SegmentElevationInput): BridgeElevationFigure | null {
  const model = buildSegmentElevation(input)
  if (!model.piers.length && !model.divisions.length) return null
  const xOf = (station: number) => FRAME.left + stationToSvg(station, model.xMin, model.xMax, 0, PLOT)
  const yOf = (station: number) => FRAME.deck + schematicDepth(station, model.soffit) * FRAME.depth
  const samples = soffitStations(model.xMin, model.xMax, model.soffit)
  for (let index = 1; index < 120; index++) samples.push(model.xMin + ((model.xMax - model.xMin) * index) / 120)
  samples.sort((a, b) => a - b)
  const soffit = samples.filter((value, index) => index === 0 || value - samples[index - 1] > SAME_STATION)
  const girder: ElevationPoint[] = [
    { x: xOf(model.xMin), y: FRAME.deck },
    { x: xOf(model.xMax), y: FRAME.deck },
    ...soffit.slice().reverse().map((station) => ({ x: xOf(station), y: yOf(station) })),
  ]
  const piers = model.piers.map((pier) => {
    const sx = xOf(pier.x)
    const bottom = yOf(pier.x)
    return {
      outline: pierOutline(sx, bottom - 2, pier.kind),
      name: pier.name,
      label: { x: sx, y: 0 },
      centerline: [
        { x: sx, y1: FRAME.deck - 14, y2: FRAME.deck - 1 },
        { x: sx, y1: bottom, y2: 0 },
      ],
    }
  })
  let lowest = FRAME.deck + FRAME.depth
  piers.forEach((pier, index) => {
    const bottom = Math.max(...pier.outline.map((point) => point.y))
    pier.centerline[1].y2 = bottom
    lowest = Math.max(lowest, bottom)
    piers[index].label = { x: pier.label.x, y: 0 }
  })
  const labelY = lowest + 16
  for (const pier of piers) pier.label.y = labelY
  const segments = elevationSegmentSpans(input.nodes).map((span) => {
    const edge = soffitStations(span.x0, span.x1, model.soffit)
    return {
      index: span.index,
      outline: [
        { x: xOf(span.x0), y: FRAME.deck },
        { x: xOf(span.x1), y: FRAME.deck },
        ...edge.slice().reverse().map((station) => ({ x: xOf(station), y: yOf(station) })),
      ],
    }
  })
  return {
    width: FRAME.width,
    height: labelY + 16,
    deckY: FRAME.deck,
    girder,
    slab: { x1: xOf(model.xMin), x2: xOf(model.xMax), y: FRAME.deck + FRAME.slab },
    divisions: model.divisions.map((division) => ({
      x: xOf(division.x),
      y1: FRAME.deck,
      y2: yOf(division.x),
      station: division.x,
      labels: division.labels,
    })),
    piers,
    spans: model.spans.map((span) => ({ label: span.label, x: xOf((span.x0 + span.x1) / 2), y: 22 })),
    segments,
  }
}
