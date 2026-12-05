/**
 * One-page Fabrication Status Summary for the selected BCM.
 * Segment order, statuses, stations, and erection errors are supplied.
 * This file does not calculate stations, targets, surveys, or erection errors.
 */
import { jsPDF } from "jspdf"
import { axisScale, axisTicks, formatAxisTick } from "./control-line-graph"
import {
  erectionErrorGraphModel,
  FABRICATION_TOLERANCE_MM,
  fabricationDisplayRange,
  fabricationToleranceAssessment,
} from "./erection-error-graph"

export { FABRICATION_TOLERANCE_MM, fabricationDisplayRange, fabricationToleranceAssessment } from "./erection-error-graph"
import type { ErectionSheet } from "./erection-sheet"
import { cantileverPredecessor } from "./form-traveller"
import { bridgeElevationFigure, elevationPiers, elevationSegmentSpans, type ElevationPoint } from "./segment-elevation"
import type { SegmentSurveyStatus } from "./survey-submission"

export type ErectionHistoryGraphSource = {
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
}

export type ErectionHistoryReport = {
  projectName: string
  packageName: string
  bcmLabel: string
  generatedOn: string
  sheet: ErectionSheet
  /** Survey Submission status for each sheet node, in the same order. */
  statuses: SegmentSurveyStatus[]
  /** Self-referenced pier nodes. Each is a start for both cantilever directions. */
  referenceIds?: string[]
} & ErectionHistoryGraphSource

const CAST_FILL: [number, number, number] = [183, 221, 168]
const READY_FILL: [number, number, number] = [255, 230, 109]
const NAVY: [number, number, number] = [23, 54, 93]
const PIER_FILL: [number, number, number] = [238, 242, 246]
const DIVISION: [number, number, number] = [142, 153, 164]
const BOX_GAP = 1.15
const MIN_BOX_WIDTH = 11.2
const PREFERRED_BOX_WIDTH = 16.8

function cleanName(value: string) {
  return String(value || "").trim().replace(/[^\w.+-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "project"
}

export function erectionHistoryPdfFilename(projectName: string, packageName: string) {
  return `Fabrication_Status_Summary_${cleanName(projectName)}_${cleanName(packageName)}.pdf`
}

/** Drop a pier prefix when the full segment label cannot fit in its box. */
export function compactSegmentLabel(label: string) {
  const full = String(label || "").trim()
  const dashed = full.match(/^[A-Za-z0-9]+-(.+)$/)
  if (dashed?.[1] && dashed[1].length < full.length) return dashed[1]
  const underscored = full.match(/^P\d+_(.+)$/i)
  if (underscored?.[1] && underscored[1].length < full.length) return underscored[1]
  return full
}

/** Columns that keep readable boxes and wrap after the row is full. */
export function fabricationStatusColumns(count: number, width: number) {
  if (count <= 0 || !(width > 0)) return 1
  const widthOf = (columns: number) => (width - BOX_GAP * (columns - 1)) / columns
  let columns = Math.max(1, Math.min(count, Math.floor((width + BOX_GAP) / (PREFERRED_BOX_WIDTH + BOX_GAP))))
  while (Math.ceil(count / columns) > 3) {
    const next = columns + 1
    if (widthOf(next) < MIN_BOX_WIDTH) break
    columns = next
  }
  return columns
}

export function fabricationStatusRows(count: number, width: number) {
  const columns = fabricationStatusColumns(count, width)
  const rows: number[][] = []
  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / columns)
    if (!rows[row]) rows[row] = []
    rows[row].push(index)
  }
  return rows
}

function statusFill(status: SegmentSurveyStatus): [number, number, number] {
  if (status === "Cast") return CAST_FILL
  if (status === "Ready") return READY_FILL
  return [255, 255, 255]
}

type IntervalNode = { id: string; index: number; x: number; status: SegmentSurveyStatus }

/**
 * Color each girder interval from the pier reference nodes outward.
 * Green is the step between two consecutive completed nodes.
 * Yellow is only the next approved node beyond the last completed node.
 * A survey on one end does not color the interval past it.
 */
export function fabricationIntervalFills(
  nodes: { id?: string; x?: number | null; status?: SegmentSurveyStatus }[],
  referenceIds: string[],
  piers: { station?: number }[],
  direction: number,
  bcmLength: number,
): SegmentSurveyStatus[] {
  const spans = elevationSegmentSpans(nodes.map((node) => ({ x: node.x })))
  const points: IntervalNode[] = []
  for (let index = 0; index < (nodes || []).length; index++) {
    const value = nodes[index]?.x
    if (value == null || !Number.isFinite(Number(value))) continue
    points.push({
      id: String(nodes[index]?.id || "").trim(),
      index,
      x: Number(value),
      status: nodes[index]?.status || "Not Cast",
    })
  }
  points.sort((a, b) => a.x - b.x)
  const localPiers = elevationPiers(piers, direction, bcmLength).map((pier) => ({ station: pier.x }))
  const sequence = points.map((point) => ({ id: point.id, label: point.id, station: point.x }))
  const predecessor = new Map<string, string>()
  for (const point of points) {
    const previous = cantileverPredecessor(sequence, localPiers, point.id)
    if (previous.existingId) predecessor.set(point.id, previous.existingId)
  }
  const byId = new Map(points.filter((point) => point.id).map((point) => [point.id, point]))
  const children = new Map<string, IntervalNode[]>()
  for (const point of points) {
    const parent = predecessor.get(point.id)
    if (!parent) continue
    const list = children.get(parent) || []
    list.push(point)
    children.set(parent, list)
  }
  const chosen = new Map<string, SegmentSurveyStatus>()
  const completed = new Set<string>()
  const keyOf = (from: IntervalNode, to: IntervalNode) => {
    const [left, right] = from.x <= to.x ? [from, to] : [to, from]
    return `${left.index}:${right.index}`
  }
  const paint = (from: IntervalNode, to: IntervalNode, status: SegmentSurveyStatus) => {
    const key = keyOf(from, to)
    if (chosen.get(key) === "Cast") return
    chosen.set(key, status)
  }
  const extend = (from: IntervalNode) => {
    if (from.status !== "Cast") return
    completed.add(from.id)
    for (const child of children.get(from.id) || []) {
      if (child.status === "Cast") {
        paint(from, child, "Cast")
        extend(child)
      } else if (child.status === "Ready") {
        paint(from, child, "Ready")
      }
    }
  }
  for (const id of referenceIds || []) {
    const origin = byId.get(String(id || "").trim())
    if (origin) extend(origin)
  }
  for (let index = 0; index < points.length - 1; index++) {
    const left = points[index]
    const right = points[index + 1]
    if (!(right.x > left.x)) continue
    if (completed.has(left.id) && completed.has(right.id)) paint(left, right, "Cast")
  }
  return spans.map((span) => {
    const left = points.find((point) => Math.abs(point.x - span.x0) <= 1e-4)
    const right = points.find((point) => Math.abs(point.x - span.x1) <= 1e-4)
    if (!left || !right) return "Not Cast"
    return chosen.get(keyOf(left, right)) || "Not Cast"
  })
}

const STATEMENT = [
  "This sheet provides a comprehensive overview of all segments during the casting progress.",
  "It provides the overall alignment which accumulates the fabrication status and the error status for each segment.",
  "The sheet also highlights the completed segments and identifies new-cast segment.",
  "Unit is in mm",
]

function drawHeader(doc: jsPDF, _report: ErectionHistoryReport, width: number) {
  doc.setTextColor(0)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(12)
  doc.text("FABRICATION STATUS SUMMARY", width / 2, 9.2, { align: "center" })
}

function drawStatement(doc: jsPDF, x: number, y: number, width: number) {
  doc.setTextColor(0)
  doc.setFontSize(8)
  const leading = 3.5
  STATEMENT.forEach((line, index) => {
    doc.setFont("helvetica", index === STATEMENT.length - 1 ? "italic" : "normal")
    let size = 8
    doc.setFontSize(size)
    while (size > 6.5 && doc.getTextWidth(line) > width) {
      size -= 0.3
      doc.setFontSize(size)
    }
    doc.text(line, x, y + index * leading)
  })
  return y + (STATEMENT.length - 1) * leading + 1.6
}

function drawConfirmation(doc: jsPDF, report: ErectionHistoryReport, width: number, top: number) {
  const left = 10
  const right = width - 10
  const gap = 8
  const column = (right - left - gap * 2) / 3
  for (const [index, role] of ["Prepared by", "Checked by", "Approved by"].entries()) {
    const x = left + index * (column + gap)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.setTextColor(20)
    doc.text(role, x, top)
    doc.setDrawColor(90)
    doc.setLineWidth(0.25)
    doc.line(x, top + 7, x + column, top + 7)
    doc.setDrawColor(176)
    doc.setLineWidth(0.3)
    doc.rect(x, top + 9, column, 11)
  }
  doc.setFont("helvetica", "normal")
  doc.setFontSize(8)
  doc.setTextColor(20)
  doc.text(`Date: ${report.generatedOn || ""}`, right, top + 23.2, { align: "right" })
}

function fillPolygon(doc: jsPDF, points: ElevationPoint[]) {
  if (points.length < 3) return
  const [first, ...rest] = points
  let x = first.x
  let y = first.y
  const deltas = rest.map((point) => {
    const delta: [number, number] = [point.x - x, point.y - y]
    x = point.x
    y = point.y
    return delta
  })
  doc.lines(deltas, first.x, first.y, [1, 1], "F", true)
}

function place(originX: number, originY: number, scale: number, point: ElevationPoint): ElevationPoint {
  return { x: originX + point.x * scale, y: originY + point.y * scale }
}

function drawBridge(doc: jsPDF, report: ErectionHistoryReport, x: number, y: number, width: number, maxHeight: number) {
  const figure = bridgeElevationFigure({
    nodes: report.sheet.nodes.map((node) => ({ label: node.label, x: node.stationX ?? undefined })),
    piers: report.piers,
    direction: report.direction,
    bcmLength: report.bcmLength,
  })
  if (!figure) return y
  const scale = Math.min(width / figure.width, maxHeight / figure.height)
  const drawW = figure.width * scale
  const originX = x + (width - drawW) / 2
  const at = (point: ElevationPoint) => place(originX, y, scale, point)
  doc.setLineDashPattern([], 0)
  for (const pier of figure.piers) {
    doc.setFillColor(PIER_FILL[0], PIER_FILL[1], PIER_FILL[2])
    doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2])
    const outline = pier.outline.map(at)
    doc.setLineWidth(0.2)
    fillPolygon(doc, outline)
    doc.lines(
      outline.slice(1).map((point, index) => {
        const previous = outline[index]
        return [point.x - previous.x, point.y - previous.y] as [number, number]
      }),
      outline[0].x,
      outline[0].y,
      [1, 1],
      "S",
      true,
    )
  }
  const intervalFills = fabricationIntervalFills(
    report.sheet.nodes.map((node, index) => ({ id: node.id, x: node.stationX, status: report.statuses[index] })),
    report.referenceIds || [],
    report.piers,
    report.direction,
    report.bcmLength,
  )
  figure.segments.forEach((segment, index) => {
    const fill = statusFill(intervalFills[index] || "Not Cast")
    doc.setFillColor(fill[0], fill[1], fill[2])
    fillPolygon(doc, segment.outline.map(at))
  })
  doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2])
  doc.setLineWidth(0.28)
  const girder = figure.girder.map(at)
  doc.lines(
    girder.slice(1).map((point, index) => {
      const previous = girder[index]
      return [point.x - previous.x, point.y - previous.y] as [number, number]
    }),
    girder[0].x,
    girder[0].y,
    [1, 1],
    "S",
    true,
  )
  const slabLeft = at({ x: figure.slab.x1, y: figure.slab.y })
  const slabRight = at({ x: figure.slab.x2, y: figure.slab.y })
  doc.setLineWidth(0.2)
  doc.line(slabLeft.x, slabLeft.y, slabRight.x, slabRight.y)
  doc.setDrawColor(DIVISION[0], DIVISION[1], DIVISION[2])
  doc.setLineWidth(0.15)
  doc.setLineDashPattern([0.7, 0.55], 0)
  for (const division of figure.divisions) {
    const top = at({ x: division.x, y: division.y1 })
    const bottom = at({ x: division.x, y: division.y2 })
    doc.line(top.x, top.y, bottom.x, bottom.y)
  }
  doc.setDrawColor(94, 106, 117)
  for (const pier of figure.piers) {
    for (const line of pier.centerline) {
      const top = at({ x: line.x, y: line.y1 })
      const bottom = at({ x: line.x, y: line.y2 })
      doc.line(top.x, top.y, bottom.x, bottom.y)
    }
  }
  doc.setLineDashPattern([], 0)
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2])
  doc.setFont("helvetica", "bold")
  doc.setFontSize(7)
  for (const span of figure.spans) {
    const point = at({ x: span.x, y: span.y })
    doc.text(span.label, point.x, point.y, { align: "center", baseline: "middle" })
  }
  for (const pier of figure.piers) {
    if (!pier.name) continue
    const point = at(pier.label)
    doc.text(pier.name, point.x, point.y, { align: "center", baseline: "alphabetic" })
  }
  return y + figure.height * scale
}

const FRAME_STROKE: [number, number, number] = [55, 72, 92]

function drawFramedBridge(doc: jsPDF, report: ErectionHistoryReport, pageWidth: number, y: number, maxHeight: number) {
  const figure = bridgeElevationFigure({
    nodes: report.sheet.nodes.map((node) => ({ label: node.label, x: node.stationX ?? undefined })),
    piers: report.piers,
    direction: report.direction,
    bcmLength: report.bcmLength,
  })
  if (!figure) return y
  const padX = 3.6
  const padTop = 1.6
  const padBottom = 2
  const legendGap = 1.4
  const legendH = 4.8
  const chrome = padTop + legendGap + legendH + padBottom
  const maxDrawH = Math.max(18, maxHeight - chrome)
  const targetDrawW = (pageWidth - 10) * 0.94
  const scale = Math.min(targetDrawW / figure.width, maxDrawH / figure.height)
  const drawW = figure.width * scale
  const drawH = figure.height * scale
  const frameW = Math.min(pageWidth - 12, drawW + padX * 2)
  const frameH = chrome + drawH
  const frameX = (pageWidth - frameW) / 2
  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(FRAME_STROKE[0], FRAME_STROKE[1], FRAME_STROKE[2])
  doc.setLineWidth(0.4)
  doc.rect(frameX, y, frameW, frameH, "FD")
  const drawX = frameX + (frameW - drawW) / 2
  drawBridge(doc, report, drawX, y + padTop, drawW, drawH)
  drawLegend(doc, frameX + 2, y + padTop + drawH + legendGap - 1.2, frameW - 4)
  doc.setDrawColor(FRAME_STROKE[0], FRAME_STROKE[1], FRAME_STROKE[2])
  doc.setLineWidth(0.4)
  doc.rect(frameX, y, frameW, frameH)
  return y + frameH
}

function drawLegend(doc: jsPDF, x: number, y: number, width: number) {
  const items: { label: string; fill: [number, number, number] }[] = [
    { label: "Cast / Survey Submitted", fill: CAST_FILL },
    { label: "Ready for Casting", fill: READY_FILL },
    { label: "Not Cast", fill: [255, 255, 255] },
  ]
  doc.setFont("helvetica", "normal")
  doc.setFontSize(7)
  const swatch = 3.3
  const gap = 7
  const itemWidth = items.map((item) => swatch + 1.6 + doc.getTextWidth(item.label))
  const total = itemWidth.reduce((sum, value) => sum + value, 0) + gap * (items.length - 1)
  let cursor = x + Math.max(0, (width - total) / 2)
  const top = y + 1.2
  items.forEach((item, index) => {
    doc.setFillColor(item.fill[0], item.fill[1], item.fill[2])
    doc.setDrawColor(item.label === "Not Cast" ? 158 : 120)
    doc.setLineWidth(0.18)
    doc.rect(cursor, top, swatch, swatch, "FD")
    doc.setTextColor(28)
    doc.text(item.label, cursor + swatch + 1.4, top + swatch / 2, { baseline: "middle" })
    cursor += itemWidth[index] + gap
  })
  return top + swatch
}

function drawGraph(
  doc: jsPDF,
  report: ErectionHistoryReport,
  heading: string,
  centerErrors: (number | null)[],
  slot: { x: number; y: number; w: number; h: number },
) {
  const model = erectionErrorGraphModel({
    labels: report.sheet.nodes.map((node) => node.label),
    stationX: report.sheet.nodes.map((node) => node.stationX),
    centerErrors,
    stageNames: report.sheet.nodes.map((node) => node.stageName),
    surveyedOn: report.sheet.nodes.map((node) => node.surveyedOn),
    piers: report.piers,
    direction: report.direction,
    bcmLength: report.bcmLength,
  })
  const yRange = fabricationDisplayRange(centerErrors)
  const assessment = fabricationToleranceAssessment(centerErrors)
  const boxW = 40
  const boxH = 5.4
  doc.setFillColor(217, 238, 213)
  doc.setDrawColor(46, 120, 70)
  doc.setLineWidth(0.3)
  doc.rect(slot.x, slot.y, boxW, boxH, "FD")
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(20, 50, 28)
  doc.text(heading, slot.x + boxW / 2, slot.y + boxH / 2, { align: "center", baseline: "middle" })
  doc.setFontSize(7.5)
  if (assessment.state === "within") doc.setTextColor(16, 90, 36)
  else if (assessment.state === "exceeds") doc.setTextColor(153, 27, 27)
  else doc.setTextColor(70)
  doc.text(assessment.text, slot.x + boxW + 2.6, slot.y + boxH / 2, { baseline: "middle" })

  const plot = {
    x: slot.x,
    y: slot.y + boxH + 3.4,
    w: slot.w - 18,
    h: Math.max(16, slot.h - boxH - 12),
  }
  const xTicks = axisTicks(model.xRange.min, model.xRange.max, 8)
  const yTicks = axisTicks(yRange.min, yRange.max, 5)
  const sx = (value: number) => plot.x + axisScale(value, model.xRange.min, model.xRange.max, plot.w)
  const sy = (value: number) => plot.y + axisScale(yRange.max - value, 0, yRange.max - yRange.min, plot.h)

  doc.setDrawColor(220)
  doc.setLineWidth(0.12)
  for (const tick of xTicks.ticks) doc.line(sx(tick), plot.y, sx(tick), plot.y + plot.h)
  for (const tick of yTicks.ticks) doc.line(plot.x, sy(tick), plot.x + plot.w, sy(tick))
  doc.setDrawColor(34)
  doc.setLineWidth(0.3)
  doc.line(plot.x, sy(0), plot.x + plot.w, sy(0))
  doc.setDrawColor(196, 22, 28)
  doc.setLineWidth(0.45)
  doc.setLineDashPattern([1.15, 0.75], 0)
  doc.line(plot.x, sy(FABRICATION_TOLERANCE_MM), plot.x + plot.w, sy(FABRICATION_TOLERANCE_MM))
  doc.line(plot.x, sy(-FABRICATION_TOLERANCE_MM), plot.x + plot.w, sy(-FABRICATION_TOLERANCE_MM))
  doc.setLineDashPattern([], 0)
  doc.setFont("helvetica", "normal")
  doc.setFontSize(6)
  doc.setTextColor(196, 22, 28)
  doc.text("+20 mm", plot.x + plot.w + 1.3, sy(FABRICATION_TOLERANCE_MM), { baseline: "middle" })
  doc.text("-20 mm", plot.x + plot.w + 1.3, sy(-FABRICATION_TOLERANCE_MM), { baseline: "middle" })
  doc.setDrawColor(25)
  doc.setLineWidth(0.35)
  for (const pier of model.piers) doc.line(sx(pier.x), plot.y, sx(pier.x), plot.y + plot.h)
  const points = model.runs.flat()
  doc.setDrawColor(196, 22, 28)
  doc.setLineWidth(0.5)
  for (const run of model.runs) {
    for (let index = 1; index < run.length; index++) {
      const previous = run[index - 1]
      const point = run[index]
      doc.line(sx(previous.x), sy(previous.y), sx(point.x), sy(point.y))
    }
  }
  doc.setFillColor(196, 22, 28)
  for (const point of points) doc.circle(sx(point.x), sy(point.y), 0.85, "F")
  doc.setDrawColor(40)
  doc.setLineWidth(0.3)
  doc.rect(plot.x, plot.y, plot.w, plot.h)

  doc.setFont("helvetica", "normal")
  doc.setFontSize(7)
  doc.setTextColor(28)
  for (const tick of xTicks.ticks) doc.text(formatAxisTick(tick, xTicks.step), sx(tick), plot.y + plot.h + 3.1, { align: "center" })
  for (const tick of yTicks.ticks) doc.text(formatAxisTick(tick, yTicks.step), plot.x - 1.4, sy(tick) + 0.7, { align: "right" })
  doc.text("X (m)", plot.x + plot.w / 2, plot.y + plot.h + 6.2, { align: "center" })
  doc.setFont("helvetica", "bold")
  doc.setFontSize(6.5)
  for (const pier of model.piers) {
    if (!pier.name) continue
    doc.text(pier.name, sx(pier.x), plot.y - 1.2, { align: "center" })
  }
  if (!points.length) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.setTextColor(90)
    doc.text("No survey measurements available.", plot.x + plot.w / 2, plot.y + plot.h / 2, { align: "center" })
  }
}

export function erectionHistoryPdf(report: ErectionHistoryReport) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: false })
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  drawHeader(doc, report, width)
  const contentX = 8
  const contentW = width - 16
  const frameBottom = drawFramedBridge(doc, report, width, 11.6, 62)
  const statementBottom = drawStatement(doc, contentX, frameBottom + 2.8, contentW)
  const signatureTop = height - 31
  const graphsTop = statementBottom + 1.4
  const slotHeight = (signatureTop - 2 - graphsTop - 1.4) / 2
  const plotX = 18
  const plotW = width - plotX - 8
  drawGraph(doc, report, "Vertical Alignment", report.sheet.nodes.map((node) => node.errorZ.center), {
    x: plotX,
    y: graphsTop,
    w: plotW,
    h: slotHeight,
  })
  drawGraph(doc, report, "Lateral Alignment", report.sheet.nodes.map((node) => node.errorY.center), {
    x: plotX,
    y: graphsTop + slotHeight + 1.4,
    w: plotW,
    h: slotHeight,
  })
  drawConfirmation(doc, report, width, signatureTop)
  doc.setDrawColor(0)
  doc.setLineWidth(0.35)
  doc.rect(5, 5, width - 10, height - 10)
  return new Uint8Array(doc.output("arraybuffer"))
}
