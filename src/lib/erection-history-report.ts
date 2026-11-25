/**
 * One-page Fabrication Status Summary for the selected BCM.
 * Segment order, statuses, stations, and erection errors are supplied.
 * This file does not calculate stations, targets, surveys, or erection errors.
 */
import { jsPDF } from "jspdf"
import { axisScale, axisTicks, formatAxisTick } from "./control-line-graph"
import { erectionErrorGraphModel } from "./erection-error-graph"
import type { ErectionSheet } from "./erection-sheet"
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
} & ErectionHistoryGraphSource

const CAST_FILL: [number, number, number] = [186, 220, 168]
const READY_FILL: [number, number, number] = [255, 236, 74]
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

function fittedLabel(doc: jsPDF, label: string, maxWidth: number) {
  const full = String(label || "").trim()
  doc.setFont("helvetica", "bold")
  const sizes = [6.4, 5.6, 5]
  for (const size of sizes) {
    doc.setFontSize(size)
    if (doc.getTextWidth(full) <= maxWidth) return { text: full, size }
  }
  const short = compactSegmentLabel(full)
  for (const size of sizes) {
    doc.setFontSize(size)
    if (doc.getTextWidth(short) <= maxWidth) return { text: short, size }
  }
  doc.setFontSize(5)
  let text = short
  while (text.length > 1 && doc.getTextWidth(text) > maxWidth) text = text.slice(0, -1)
  return { text, size: 5 }
}

const STATEMENT = [
  "This sheet provides a comprehensive overview of all segments during the casting progress.",
  "It provides the overall alignment which accumulates the fabrication status and the error status for each segment.",
  "The sheet also highlights the completed segments and identifies new-cast segment.",
  "Unit is in mm",
]

function drawHeader(doc: jsPDF, report: ErectionHistoryReport, width: number) {
  doc.setTextColor(0)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(12)
  doc.text("FABRICATION STATUS SUMMARY", width / 2, 10.5, { align: "center" })
  const meta = `Project: ${report.projectName || "—"}    Package: ${report.packageName || "—"}    BCM: ${report.bcmLabel || "—"}`
  doc.setFont("helvetica", "normal")
  let size = 8
  doc.setFontSize(size)
  const limit = width - 16
  while (size > 6.5 && doc.getTextWidth(meta) > limit) {
    size -= 0.4
    doc.setFontSize(size)
  }
  doc.text(meta, width / 2, 15.4, { align: "center" })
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
  const left = 12
  const right = width - 12
  const date = `( ${report.generatedOn || ""} )`
  doc.setFont("helvetica", "normal")
  doc.setFontSize(9)
  doc.setTextColor(0)
  doc.text(date, right, top, { align: "right" })
  const dateWidth = doc.getTextWidth(date)
  const bandRight = right - dateWidth - 10
  const column = (bandRight - left) / 3
  for (const [index, role] of ["Prepared by", "Checked by", "Approved by"].entries()) {
    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.text(role, left + column * index, top)
  }
}

function drawStatus(doc: jsPDF, report: ErectionHistoryReport, x: number, y: number, width: number) {
  const labels = report.sheet.nodes.map((node) => node.label)
  const rows = fabricationStatusRows(labels.length, width)
  const columns = Math.max(1, ...rows.map((row) => row.length))
  const boxW = Math.min(28, (width - BOX_GAP * (columns - 1)) / columns)
  const boxH = rows.length <= 2 ? 7.4 : rows.length === 3 ? 6.5 : 5.8
  const rowGap = 1.15
  rows.forEach((row, rowIndex) => {
    const top = y + rowIndex * (boxH + rowGap)
    row.forEach((nodeIndex, column) => {
      const left = x + column * (boxW + BOX_GAP)
      const status = report.statuses[nodeIndex] || "Not Cast"
      const fill = statusFill(status)
      doc.setFillColor(fill[0], fill[1], fill[2])
      doc.setDrawColor(status === "Not Cast" ? 158 : 120)
      doc.setLineWidth(0.18)
      doc.rect(left, top, boxW, boxH, "FD")
      const fitted = fittedLabel(doc, labels[nodeIndex] || "", boxW - 1.4)
      doc.setFont("helvetica", "bold")
      doc.setFontSize(fitted.size)
      doc.setTextColor(28)
      doc.text(fitted.text, left + boxW / 2, top + boxH / 2, { align: "center", baseline: "middle" })
    })
  })
  const height = rows.length ? rows.length * boxH + (rows.length - 1) * rowGap : 0
  return { bottom: y + height }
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
  title: string,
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
  const plot = {
    x: slot.x,
    y: slot.y + 8,
    w: slot.w,
    h: Math.max(18, slot.h - 15),
  }
  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.setTextColor(20)
  doc.text(title, plot.x + plot.w / 2, slot.y + 2.8, { align: "center" })
  const xTicks = axisTicks(model.xRange.min, model.xRange.max, 8)
  const yTicks = axisTicks(model.yRange.min, model.yRange.max, 5)
  const sx = (value: number) => plot.x + axisScale(value, model.xRange.min, model.xRange.max, plot.w)
  const sy = (value: number) => plot.y + axisScale(model.yRange.max - value, 0, model.yRange.max - model.yRange.min, plot.h)

  doc.setDrawColor(220)
  doc.setLineWidth(0.12)
  for (const tick of xTicks.ticks) doc.line(sx(tick), plot.y, sx(tick), plot.y + plot.h)
  for (const tick of yTicks.ticks) doc.line(plot.x, sy(tick), plot.x + plot.w, sy(tick))
  doc.setDrawColor(34)
  doc.setLineWidth(0.3)
  doc.line(plot.x, sy(0), plot.x + plot.w, sy(0))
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
  for (const point of points) doc.circle(sx(point.x), sy(point.y), 0.95, "F")
  doc.setDrawColor(40)
  doc.setLineWidth(0.3)
  doc.rect(plot.x, plot.y, plot.w, plot.h)

  doc.setFont("helvetica", "normal")
  doc.setFontSize(7)
  doc.setTextColor(28)
  for (const tick of xTicks.ticks) doc.text(formatAxisTick(tick, xTicks.step), sx(tick), plot.y + plot.h + 3.1, { align: "center" })
  for (const tick of yTicks.ticks) doc.text(formatAxisTick(tick, yTicks.step), plot.x - 1.4, sy(tick) + 0.8, { align: "right" })
  doc.text("X (m)", plot.x + plot.w / 2, plot.y + plot.h + 6.1, { align: "center" })
  doc.text("Erection Error (mm)", 11, plot.y + plot.h / 2, { angle: 90 })
  doc.setFont("helvetica", "bold")
  doc.setFontSize(6.5)
  for (const pier of model.piers) {
    if (!pier.name) continue
    doc.text(pier.name, sx(pier.x), plot.y - 1.4, { align: "center" })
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
  const status = drawStatus(doc, report, contentX, 18.2, contentW)
  const legendBottom = drawLegend(doc, contentX, status.bottom + 0.8, contentW)
  const statementBottom = drawStatement(doc, contentX, legendBottom + 3.6, contentW)
  const signatureTop = height - 27
  const graphsTop = statementBottom + 1.2
  const slotHeight = (signatureTop - 4.5 - graphsTop - 1.2) / 2
  const plotX = 22
  const plotW = width - plotX - 10
  drawGraph(doc, report, "VERTICAL ERECTION ERROR (mm)", report.sheet.nodes.map((node) => node.errorZ.center), {
    x: plotX,
    y: graphsTop,
    w: plotW,
    h: slotHeight,
  })
  drawGraph(doc, report, "LATERAL ERECTION ERROR (mm)", report.sheet.nodes.map((node) => node.errorY.center), {
    x: plotX,
    y: graphsTop + slotHeight + 1.2,
    w: plotW,
    h: slotHeight,
  })
  drawConfirmation(doc, report, width, signatureTop)
  doc.setDrawColor(0)
  doc.setLineWidth(0.35)
  doc.rect(5, 5, width - 10, height - 10)
  return new Uint8Array(doc.output("arraybuffer"))
}
