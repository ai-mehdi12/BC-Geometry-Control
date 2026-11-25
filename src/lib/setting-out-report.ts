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

export function settingOutPdf(report: SettingOutReport) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3", compress: false })
  doc.setFont("helvetica", "bold")
  doc.setFontSize(14)
  doc.text("BC Geometry Control — Setting Out Coordinates", 12, 12)
  doc.setFont("helvetica", "normal")
  doc.setFontSize(9)
  metadataLines(report).forEach((line, index) => doc.text(line, 12, 20 + index * 5))
  doc.setFontSize(10)
  doc.text("Piers Coordinate — global reference coordinates", 12, 52)
  const paintPage = () => {
    doc.setFontSize(8)
    doc.text(`Page ${doc.getCurrentPageInfo().pageNumber} of ${doc.getNumberOfPages()}`, doc.internal.pageSize.getWidth() - 32, doc.internal.pageSize.getHeight() - 8)
  }
  autoTable(doc, {
    startY: 56,
    head: [["Pier", "Global X", "Global Y", "Global Z"]],
    body: report.piers.map((pier) => [pier.name, textNumber(pier.x), textNumber(pier.y), textNumber(pier.z)]),
    styles: { fontSize: 8, cellPadding: 1.4, lineWidth: 0.1, overflow: "linebreak", valign: "middle" },
    headStyles: { fillColor: [240, 240, 240], textColor: 20, fontStyle: "bold" },
    theme: "grid",
    showHead: "everyPage",
    margin: { top: 16, left: 12, right: 12 },
  })
  const afterPiers = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 70
  doc.setFontSize(10)
  doc.text(`${report.mode} Control Points Coordinate`, 12, afterPiers + 8)
  autoTable(doc, {
    startY: afterPiers + 12,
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
    styles: { fontSize: 8, cellPadding: 1.2, lineWidth: 0.1, overflow: "linebreak", valign: "middle" },
    headStyles: { fillColor: [240, 240, 240], textColor: 20, fontStyle: "bold", halign: "center" },
    columnStyles: { 0: { halign: "left", cellWidth: 42 } },
    theme: "grid",
    showHead: "everyPage",
    margin: { top: 16, left: 12, right: 12 },
  })
  const pageCount = doc.getNumberOfPages()
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page)
    paintPage()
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
