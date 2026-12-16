import ExcelJS from "exceljs"
import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import type { SettingOutReport, SettingOutTriple } from "./setting-out"

const NUMBER_FORMAT = "0.0000"

function textNumber(value: number | null) {
  return value == null || !Number.isFinite(value) ? "" : value.toFixed(4)
}

function pointCells(point: SettingOutTriple) {
  return [textNumber(point.x), textNumber(point.y), textNumber(point.z)]
}

function metadataLines(report: SettingOutReport) {
  return [
    `Project: ${report.projectName}`,
    `Package: ${report.packageName}`,
    `BCM: ${report.bcmLabel}`,
    `Coordinate System: ${report.mode}`,
    `Approved Elevation Adjustment (mm): ${report.adjustmentMm.toFixed(3)}`,
    `Date: ${report.generatedOn}`,
  ]
}

const SHEET_MARGIN = 8
const FRAME_INSET = 6

function pageSize(doc: jsPDF) {
  return { width: doc.internal.pageSize.getWidth(), height: doc.internal.pageSize.getHeight() }
}

function drawSheetFrame(doc: jsPDF) {
  const { width, height } = pageSize(doc)
  doc.setDrawColor(0)
  doc.setLineWidth(0.4)
  doc.rect(FRAME_INSET, FRAME_INSET, width - FRAME_INSET * 2, height - FRAME_INSET * 2)
}

function drawCell(doc: jsPDF, x: number, y: number, width: number, height: number, text: string, options: { header?: boolean; align?: "left" | "center"; fontSize?: number }) {
  const fontSize = options.fontSize ?? 7
  doc.setDrawColor(0)
  doc.setLineWidth(0.15)
  if (options.header) doc.setFillColor(232, 232, 232)
  else doc.setFillColor(255, 255, 255)
  doc.rect(x, y, width, height, "FD")
  doc.setTextColor(0)
  doc.setFont("helvetica", options.header ? "bold" : "normal")
  doc.setFontSize(fontSize)
  const align = options.align ?? "center"
  doc.text(text, align === "left" ? x + 1.2 : x + width / 2, y + height / 2, {
    align,
    baseline: "middle",
  })
}

function drawChainage(doc: jsPDF, labels: string[], x: number, y: number, width: number) {
  const count = Math.max(labels.length, 1)
  const cell = width / count
  const radius = 0.7
  doc.setFont("helvetica", "normal")
  const longest = (size: number) => {
    doc.setFontSize(size)
    return labels.reduce((max, label) => Math.max(max, doc.getTextWidth(label || " ")), 0)
  }
  let fontSize = 7
  while (fontSize > 3.5 && (fontSize * 0.36 > cell - 1.6 || longest(fontSize) > 18)) fontSize -= 0.25
  const height = Math.max(10, longest(fontSize) + 2.8)
  doc.setDrawColor(0)
  doc.setLineWidth(0.2)
  doc.line(x, y, x + width, y)
  doc.line(x, y + height, x + width, y + height)
  const centerY = y + height / 2
  labels.forEach((label, index) => {
    const nodeX = x + index * cell
    doc.setDrawColor(0)
    doc.setLineWidth(0.2)
    doc.line(nodeX, y, nodeX, y + height)
    doc.setFillColor(0, 0, 0)
    doc.circle(nodeX, centerY, radius, "F")
    doc.setFont("helvetica", "normal")
    doc.setFontSize(fontSize)
    doc.setTextColor(0)
    const textWidth = doc.getTextWidth(label)
    doc.text(label, nodeX + cell / 2 + fontSize * 0.12, centerY + textWidth / 2, { angle: 90 })
  })
  const arrowY = y + height + 4.2
  const text = "Increasing Chainage"
  doc.setFont("helvetica", "normal")
  doc.setFontSize(7)
  const textWidth = doc.getTextWidth(text)
  const textX = x + width / 2 - textWidth / 2
  doc.text(text, textX, arrowY)
  const tip = textX + textWidth + 8
  doc.setLineWidth(0.25)
  doc.line(textX + textWidth + 1.4, arrowY - 0.6, tip, arrowY - 0.6)
  doc.line(tip, arrowY - 0.6, tip - 1.8, arrowY - 1.5)
  doc.line(tip, arrowY - 0.6, tip - 1.8, arrowY + 0.3)
  return arrowY + 2.2
}

function drawConfirmation(doc: jsPDF, y: number) {
  const { width } = pageSize(doc)
  const left = SHEET_MARGIN
  const right = width - SHEET_MARGIN
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(0)
  doc.text("CONFIRM BY:", left, y + 4)
  const boxX = left + 28
  const gap = 4
  const boxW = (right - boxX - gap * 2) / 3
  const boxH = 20
  ;["ENVICO", "SURVEY", "CHECK"].forEach((label, index) => {
    const x = boxX + index * (boxW + gap)
    doc.setDrawColor(0)
    doc.setLineWidth(0.25)
    doc.setFillColor(255, 255, 255)
    doc.rect(x, y, boxW, boxH, "S")
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8)
    doc.text(label, x + boxW / 2, y + 4.2, { align: "center" })
  })
}

export function settingOutPdf(report: SettingOutReport) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: false })
  const { width, height } = pageSize(doc)
  const left = SHEET_MARGIN
  const right = width - SHEET_MARGIN
  const contentWidth = right - left
  drawSheetFrame(doc)

  doc.setTextColor(0)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(11)
  doc.text("BC Geometry Control", width / 2, 13, { align: "center" })
  doc.setFontSize(14)
  doc.text("SETTING OUT COORDINATES", width / 2, 19, { align: "center" })

  const dateW = 46
  const dateX = right - dateW
  drawCell(doc, dateX, 8.5, 16, 7, "Date", { header: true, fontSize: 7 })
  drawCell(doc, dateX + 16, 8.5, dateW - 16, 7, report.generatedOn, { fontSize: 7 })

  let cursor = 24
  const infoW = 86
  const infoLabel = 24
  const infoRows: [string, string][] = [
    ["Project", report.projectName],
    ["Package", report.packageName],
    ["BCM", report.bcmLabel],
  ]
  infoRows.forEach((row, index) => {
    const y = cursor + index * 6.2
    drawCell(doc, left, y, infoLabel, 6.2, row[0], { header: true, align: "left", fontSize: 7.5 })
    drawCell(doc, left + infoLabel, y, infoW - infoLabel, 6.2, row[1], { align: "left", fontSize: 7.5 })
  })

  const pierX = left + infoW + 8
  const pierW = right - pierX
  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.text("Pier Coordinates", pierX + pierW / 2, cursor + 3.2, { align: "center" })
  const pierCols = [pierW * 0.22, pierW * 0.26, pierW * 0.26, pierW * 0.26]
  const pierHead = ["Pier", "X", "Y", "Z"]
  let pierCursor = cursor + 5
  pierHead.forEach((title, index) => {
    const x = pierX + pierCols.slice(0, index).reduce((sum, value) => sum + value, 0)
    drawCell(doc, x, pierCursor, pierCols[index], 5.4, title, { header: true, fontSize: 7 })
  })
  const pierBody = report.piers.length ? report.piers : []
  pierBody.forEach((pier, rowIndex) => {
    const y = pierCursor + 5.4 + rowIndex * 5.2
    const values = [pier.name, textNumber(pier.x), textNumber(pier.y), textNumber(pier.z)]
    values.forEach((value, index) => {
      const x = pierX + pierCols.slice(0, index).reduce((sum, width) => sum + width, 0)
      drawCell(doc, x, y, pierCols[index], 5.2, value, { align: index === 0 ? "center" : "center", fontSize: 6.5 })
    })
  })
  const infoBottom = cursor + infoRows.length * 6.2
  const pierBottom = pierCursor + 5.4 + Math.max(pierBody.length, 1) * 5.2
  cursor = Math.max(infoBottom, pierBottom) + 5

  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.text("Control Point Layout", width / 2, cursor, { align: "center" })
  cursor = drawChainage(doc, report.nodes.map((node) => node.label), left, cursor + 2, contentWidth) + 4

  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.text(`${report.mode} Control Points Coordinate`, width / 2, cursor, { align: "center" })
  const labelWidth = 32
  const valueWidth = (contentWidth - labelWidth) / 9
  const columnStyles: Record<number, { cellWidth: number; halign?: "left" | "center" }> = {
    0: { cellWidth: labelWidth, halign: "left" },
  }
  for (let column = 1; column <= 9; column++) columnStyles[column] = { cellWidth: valueWidth, halign: "center" }

  autoTable(doc, {
    startY: cursor + 2,
    margin: { top: 14, left, right: SHEET_MARGIN, bottom: 12 },
    head: [
      [
        { content: "Segment Node Label", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
        { content: "Center", colSpan: 3, styles: { halign: "center" } },
        { content: "East", colSpan: 3, styles: { halign: "center" } },
        { content: "West", colSpan: 3, styles: { halign: "center" } },
      ],
      ["X", "Y", "Z", "X", "Y", "Z", "X", "Y", "Z"],
    ],
    body: report.nodes.map((node) => [node.label, ...pointCells(node.center), ...pointCells(node.east), ...pointCells(node.west)]),
    styles: { fontSize: 6.5, cellPadding: 0.7, lineWidth: 0.15, lineColor: [0, 0, 0], textColor: 0, overflow: "linebreak", valign: "middle" },
    headStyles: { fillColor: [232, 232, 232], textColor: 0, fontStyle: "bold", halign: "center" },
    bodyStyles: { fillColor: 255 },
    columnStyles,
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    tableWidth: contentWidth,
    didDrawPage: (data) => {
      drawSheetFrame(doc)
      if (data.pageNumber > 1) {
        doc.setFont("helvetica", "bold")
        doc.setFontSize(9)
        doc.setTextColor(0)
        doc.text("SETTING OUT COORDINATES", width / 2, 11, { align: "center" })
      }
    },
  })

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursor + 20
  const confirmationTop = height - FRAME_INSET - 24
  if (finalY + 4 > confirmationTop) {
    doc.addPage()
    drawSheetFrame(doc)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.setTextColor(0)
    doc.text("SETTING OUT COORDINATES", width / 2, 12, { align: "center" })
    drawConfirmation(doc, pageSize(doc).height - FRAME_INSET - 24)
  } else {
    drawConfirmation(doc, confirmationTop)
  }
  return new Uint8Array(doc.output("arraybuffer"))
}

function writeNumber(cell: ExcelJS.Cell, value: number | null) {
  if (value == null || !Number.isFinite(value)) {
    cell.value = null
    return
  }
  cell.value = value
  cell.numFmt = NUMBER_FORMAT
}

function border(cell: ExcelJS.Cell) {
  const edge: ExcelJS.Border = { style: "thin", color: { argb: "FFB5B5B5" } }
  cell.border = { top: edge, left: edge, bottom: edge, right: edge }
}

export async function settingOutWorkbook(report: SettingOutReport) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("Setting Out Coordinates", {
    views: [{ state: "frozen", ySplit: 14, showGridLines: true }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 },
  })
  sheet.getColumn(1).width = 28
  for (let column = 2; column <= 10; column++) sheet.getColumn(column).width = 16
  sheet.getRow(1).height = 20
  sheet.mergeCells("A1:J1")
  sheet.getCell("A1").value = "BC Geometry Control — Setting Out Coordinates"
  sheet.getCell("A1").font = { bold: true, size: 14 }
  metadataLines(report).forEach((line, index) => {
    sheet.mergeCells(index + 2, 1, index + 2, 6)
    sheet.getCell(index + 2, 1).value = line
  })
  sheet.getCell("A9").value = "Piers Coordinate — global reference coordinates"
  sheet.getCell("A9").font = { bold: true }
  const pierHead = ["Pier", "Global X", "Global Y", "Global Z"]
  pierHead.forEach((title, index) => {
    const cell = sheet.getCell(10, index + 1)
    cell.value = title
    cell.font = { bold: true }
    border(cell)
  })
  report.piers.forEach((pier, index) => {
    const row = 11 + index
    const name = sheet.getCell(row, 1)
    name.value = pier.name
    border(name)
    ;[pier.x, pier.y, pier.z].forEach((value, column) => {
      const cell = sheet.getCell(row, column + 2)
      writeNumber(cell, value)
      border(cell)
    })
    sheet.getRow(row).height = 18
  })
  const controlTitle = report.piers.length + 12
  sheet.getCell(controlTitle, 1).value = `${report.mode} Control Points Coordinate`
  sheet.getCell(controlTitle, 1).font = { bold: true }
  const groupRow = controlTitle + 1
  const axisRow = groupRow + 1
  sheet.mergeCells(groupRow, 1, axisRow, 1)
  sheet.getCell(groupRow, 1).value = "Segment Node Label"
  const groups = ["Center", "East", "West"]
  groups.forEach((title, index) => {
    const start = 2 + index * 3
    sheet.mergeCells(groupRow, start, groupRow, start + 2)
    sheet.getCell(groupRow, start).value = title
    ;["X", "Y", "Z"].forEach((axis, offset) => {
      sheet.getCell(axisRow, start + offset).value = axis
    })
  })
  for (let column = 1; column <= 10; column++) {
    border(sheet.getCell(groupRow, column))
    border(sheet.getCell(axisRow, column))
    sheet.getCell(groupRow, column).font = { bold: true }
    sheet.getCell(axisRow, column).font = { bold: true }
    sheet.getCell(groupRow, column).alignment = { horizontal: "center", vertical: "middle" }
    sheet.getCell(axisRow, column).alignment = { horizontal: "center" }
  }
  sheet.getRow(groupRow).height = 18
  sheet.getRow(axisRow).height = 18
  report.nodes.forEach((node, index) => {
    const row = axisRow + 1 + index
    const label = sheet.getCell(row, 1)
    label.value = node.label
    border(label)
    const values = [node.center, node.east, node.west].flatMap((point) => [point.x, point.y, point.z])
    values.forEach((value, column) => {
      const cell = sheet.getCell(row, column + 2)
      writeNumber(cell, value)
      border(cell)
    })
    sheet.getRow(row).height = 18
  })
  sheet.views = [{ state: "frozen", ySplit: axisRow, showGridLines: true }]
  const buffer = await workbook.xlsx.writeBuffer()
  return new Uint8Array(buffer)
}
