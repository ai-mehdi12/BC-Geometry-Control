import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import type { CastingApproval } from "./casting-approval"
import {
  formSettingAdjustmentPdfTableBody,
  formSettingDate,
  formSettingForExport,
  formSettingPdfFilename,
  formSettingPierHeading,
  formSettingX,
} from "./form-setting-sheet"

const CANCELLED_MARK = "CANCELLED - NOT VALID FOR CASTING"

function textNumber(value: number | null, digits: number) {
  if (value == null || !Number.isFinite(value)) return ""
  const text = value.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

export type FtCastingReport = {
  approval: CastingApproval
  /** Approved Setting Out local X (m) at Center for the segment on this sheet. */
  settingOutLocalXCenter?: number | null
  imageDataUrl?: string | null
}

const TRAVELLER_ASPECT = 716 / 722

export function ftCastingPdf(report: FtCastingReport) {
  const approval = report.approval
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: false })
  const pageWidth = doc.internal.pageSize.getWidth()
  const left = 14
  const right = pageWidth - 14
  const width = right - left
  const cancelled = approval.status === "cancelled"
  const sheet = approval.formSetting
  const segment = sheet?.segment || approval.nextLabel || approval.nextNodeId
  const pier = sheet?.pier || formSettingPierHeading(segment)
  const station = sheet?.x || { west: null, center: null, east: null }
  const y = sheet?.y || approval.targetY
  const z = sheet?.z || approval.targetZ
  doc.setDrawColor(0)
  doc.setLineWidth(0.3)
  doc.rect(8, 8, pageWidth - 16, 281)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(13)
  doc.text("FORM SETTING COORDINATE", pageWidth / 2, 16, { align: "center" })
  doc.setFontSize(8)
  if (cancelled) {
    doc.setTextColor(157, 44, 44)
    doc.text(CANCELLED_MARK, pageWidth / 2, 21, { align: "center" })
    doc.setTextColor(0, 0, 0)
  } else {
    doc.setTextColor(31, 122, 58)
    doc.text("APPROVED FOR CASTING", pageWidth / 2, 21, { align: "center" })
    doc.setTextColor(0, 0, 0)
  }
  const boxW = (width - 8) / 3
  const boxY = 24
  const fields = [
    ["Pier", pier],
    ["SEG. No.", segment],
    ["Date", formSettingDate(approval.approvedAt, approval.status === "approved")],
  ]
  fields.forEach(([label, value], index) => {
    const x0 = left + index * (boxW + 4)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(7)
    doc.text(label, x0, boxY)
    doc.rect(x0, boxY + 1.2, boxW, 7)
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.text(value, x0 + boxW / 2, boxY + 5.6, { align: "center" })
  })
  const rowTop = 40
  const gap = 3
  const tableW = Math.min(56, width * 0.32)
  const imageW = width - tableW - gap
  const imageH = imageW * TRAVELLER_ASPECT
  const localXCenter =
    report.settingOutLocalXCenter != null && Number.isFinite(report.settingOutLocalXCenter)
      ? report.settingOutLocalXCenter
      : null
  doc.setFont("helvetica", "bold")
  doc.setFontSize(7.5)
  doc.text("F/T SETTING ADJUSTMENTS", left + tableW / 2, rowTop, { align: "center" })
  autoTable(doc, {
    startY: rowTop + 3,
    margin: { left, right: pageWidth - left - tableW },
    tableWidth: tableW,
    theme: "grid",
    pageBreak: "avoid",
    rowPageBreak: "avoid",
    head: [["Item", "Unit", "Center"]],
    body: formSettingAdjustmentPdfTableBody({
      stationLocalXCenter: localXCenter,
      settingOutZ: approval.settingOutZ,
      siteZ: approval.siteZ,
      wetConcreteZ: approval.wetConcreteZ,
    }).map((row) => [...row]),
    styles: { fontSize: 6.5, halign: "center", valign: "middle", lineWidth: 0.2, lineColor: 0, textColor: 0, cellPadding: 0.9 },
    headStyles: { fillColor: [232, 245, 233], textColor: 0, fontStyle: "bold" },
    bodyStyles: { fillColor: 255 },
    columnStyles: { 0: { halign: "left", fontStyle: "bold", cellWidth: 24 } },
  })
  const tableBottom = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? rowTop + 34
  const blockH = Math.max(tableBottom - rowTop, imageH)
  if (report.imageDataUrl) {
    const imageX = left + tableW + gap
    const imageY = rowTop + (blockH - imageH) / 2
    doc.addImage(report.imageDataUrl, "PNG", imageX, imageY, imageW, imageH)
    drawTravellerMarks(doc, imageX, imageY, imageW, imageH, approval.existingLabel, segment)
  }
  let cursor = rowTop + blockH + 3
  const planHeight = 40
  drawSegment(doc, left, cursor, width, planHeight, segment)
  cursor += planHeight + 5
  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.setTextColor(0, 0, 0)
  doc.text("SETTING-OUT VALUES", pageWidth / 2, cursor, { align: "center" })
  const points = [
    ["A", station.west, y.west, z.west],
    ["B", station.center, y.center, z.center],
    ["C", station.east, y.east, z.east],
  ] as const
  autoTable(doc, {
    startY: cursor + 2,
    margin: { left: left + 18, right: left + 18 },
    theme: "grid",
    pageBreak: "avoid",
    rowPageBreak: "avoid",
    head: [["CP", "X (m)", "Y (m)", "Z (m)"]],
    body: points.map(([name, px, py, pz]) => [name, textNumber(px, 4), textNumber(py, 4), textNumber(pz, 4)]),
    styles: { fontSize: 8, halign: "center", valign: "middle", lineWidth: 0.2, lineColor: 0, textColor: 0, cellPadding: 1.2 },
    headStyles: { fillColor: [232, 245, 233], textColor: 0, fontStyle: "bold" },
    bodyStyles: { fillColor: 255 },
  })
  const afterTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursor + 28
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.text("CONFIRMED BY:", left, afterTable + 6)
  const signW = (width - 12) / 3
  const signTop = afterTable + 8
  ;["ENVICO", "SURVEY", "CHECK"].forEach((label, index) => {
    const x0 = left + index * (signW + 6)
    doc.rect(x0, signTop, signW, 22)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(7)
    doc.text(label, x0 + signW / 2, signTop + 4, { align: "center" })
  })
  return new Uint8Array(doc.output("arraybuffer"))
}

export const NO_APPROVED_FORM_SETTING_SHEET = "No valid approved Form Setting Sheet is available for this segment."

/** An active approval only. A missing or cancelled revision is not a form setting sheet. */
export function activeFormSettingApproval(approval: CastingApproval | null | undefined) {
  if (!approval || approval.status !== "approved") return null
  return approval
}

/**
 * The form setting coordinate PDF for one active approval.
 * A stored snapshot is printed as saved. The station and approval targets are
 * only the fallback already used when an older approval has no snapshot.
 */
export function formSettingSheetPdf(input: {
  approval: CastingApproval | null | undefined
  segmentLabel: string
  stationX: number | null
  /** Approved Setting Out local X (m) at Center for this segment. */
  settingOutLocalXCenter?: number | null
  selfReferenced?: boolean
  imageDataUrl?: string | null
}) {
  const approval = activeFormSettingApproval(input.approval)
  if (!approval) return null
  const segment = String(input.segmentLabel || approval.nextLabel || "")
  const snapshot = formSettingForExport(approval.formSetting, {
    pier: formSettingPierHeading(segment),
    segment,
    x: formSettingX(input.stationX),
    y: approval.targetY,
    z: approval.targetZ,
  })
  const bytes = ftCastingPdf({
    approval: {
      ...approval,
      existingLabel: input.selfReferenced ? "" : approval.existingLabel,
      formSetting: snapshot,
    },
    settingOutLocalXCenter: input.settingOutLocalXCenter ?? null,
    imageDataUrl: input.imageDataUrl,
  })
  return {
    bytes,
    filename: formSettingPdfFilename(snapshot.segment || approval.nextLabel || "segment", approval.revision),
  }
}

export async function formTravellerImageDataUrl() {
  try {
    if (typeof fetch !== "function" || typeof FileReader === "undefined") return null
    const response = await fetch("/form-traveller.png?v=2")
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function drawSegment(doc: jsPDF, x: number, y: number, width: number, height: number, segment: string) {
  doc.setDrawColor(0)
  doc.setLineWidth(0.4)
  doc.rect(x, y, width, height)
  const points = [
    { x: x + width * 0.16, name: "A", side: "West" },
    { x: x + width * 0.5, name: "B", side: "Center" },
    { x: x + width * 0.84, name: "C", side: "East" },
  ]
  points.forEach((point) => {
    doc.setFillColor(46, 125, 50)
    doc.rect(point.x - 1.1, y - 1.1, 2.2, 2.2, "F")
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8)
    doc.setTextColor(0, 0, 0)
    doc.text(point.name, point.x, y - 2.4, { align: "center" })
    doc.setFont("helvetica", "normal")
    doc.setFontSize(7)
    doc.text(point.side, point.x, y + 5, { align: "center" })
  })
  doc.setTextColor(21, 101, 192)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.text(`NEW CAST - ${segment || ""}`, x + 4, y + height * 0.48)
  doc.setTextColor(0, 0, 0)
  doc.setFont("helvetica", "normal")
  doc.setFontSize(7)
  const originX = x + width * 0.5
  const originY = y + height * 0.78
  doc.setLineWidth(0.3)
  doc.line(originX, originY, originX, originY - 9)
  doc.line(originX, originY - 9, originX - 1, originY - 7)
  doc.line(originX, originY - 9, originX + 1, originY - 7)
  doc.text("X", originX + 1.6, originY - 7.4)
  doc.line(originX, originY, originX + 11, originY)
  doc.line(originX + 11, originY, originX + 9, originY - 1)
  doc.line(originX + 11, originY, originX + 9, originY + 1)
  doc.text("Y", originX + 12, originY + 0.8)
}

function drawTravellerMarks(doc: jsPDF, x: number, y: number, width: number, height: number, existingLabel: string, nextLabel: string) {
  const marks = [
    [EXISTING_MARK, existingLabel],
    [NEXT_MARK, nextLabel],
  ] as const
  marks.forEach(([point, label]) => {
    const text = String(label || "")
    if (!text) return
    const cx = x + width * point.x
    const cy = y + height * point.y
    const radius = Math.max(width * 0.034, 3.2)
    const rx = Math.max(radius, text.length * 0.85)
    doc.setFillColor(254, 199, 4)
    doc.ellipse(cx, cy, rx, radius, "F")
    doc.setFont("helvetica", "bold")
    doc.setFontSize(text.length > 6 ? 6 : 7)
    doc.setTextColor(16, 34, 74)
    doc.text(text, cx, cy, { align: "center", baseline: "middle" })
  })
  doc.setTextColor(0, 0, 0)
}

const EXISTING_MARK = { x: 0.5011, y: 0.2425 }
const NEXT_MARK = { x: 0.8862, y: 0.2489 }

export function paintFtCastingIllustration(image: CanvasImageSource, width: number, height: number, existingLabel: string, nextLabel: string) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return ""
  ctx.drawImage(image, 0, 0, width, height)
  const draw = (label: string, point: { x: number; y: number }) => {
    const x = width * point.x
    const y = height * point.y
    const radius = Math.max(width * 0.0385, 8)
    ctx.beginPath()
    ctx.fillStyle = "#fec704"
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#10224a"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    const size = label.length > 8 ? 10 : label.length > 5 ? 11 : label.length > 3 ? 12 : 13
    ctx.font = `700 ${size}px sans-serif`
    ctx.fillText(label, x, y)
  }
  if (existingLabel) draw(existingLabel, EXISTING_MARK)
  if (nextLabel) draw(nextLabel, NEXT_MARK)
  return canvas.toDataURL("image/png")
}
