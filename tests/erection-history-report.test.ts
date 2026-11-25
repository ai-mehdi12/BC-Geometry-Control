import assert from "node:assert/strict"
import test from "node:test"
import { compactSegmentLabel, erectionHistoryPdf, erectionHistoryPdfFilename, fabricationStatusRows, type ErectionHistoryReport } from "../src/lib/erection-history-report"
import type { ErectionNode } from "../src/lib/erection-sheet"

function triple(west: number | null, center: number | null, east: number | null) {
  return { west, center, east }
}

function node(label: string, surveyed: boolean): ErectionNode {
  const blank = triple(null, null, null)
  return {
    id: label,
    label,
    stationX: label === "P2-S00" ? 55 : 50.6,
    theoreticalZ: triple(24.1782, 24.1782, 24.1782),
    controlLineMm: surveyed ? 2 : null,
    stageId: surveyed ? "3" : "",
    stageName: surveyed ? "CS3011_Seg01_FT-S Setting" : "",
    targetZ: surveyed ? triple(25.554, 25.554, 25.554) : blank,
    targetY: surveyed ? triple(-4.25, 0.0001, 4.25) : blank,
    surveyZ: surveyed ? triple(25.55, 25.55, 25.55) : blank,
    surveyY: surveyed ? triple(-4.25, -0.001, 4.25) : blank,
    errorZ: surveyed ? triple(4, 4, 4) : blank,
    errorY: surveyed ? triple(0.1, 1.1, -0.2) : blank,
    temperatureC: surveyed ? 25 : null,
    surveyedOn: surveyed ? "2026-11-20" : "",
  }
}

function report(): ErectionHistoryReport {
  const nodes = [node("P2-S00", true), node("P2-S01", false)]
  for (let index = 0; index < 10; index++) nodes.push(node(`P2-S${String(index + 2).padStart(2, "0")}`, false))
  return {
    projectName: "VIA06",
    packageName: "P684_P687",
    bcmLabel: "P684 to P687",
    generatedOn: "2026-11-24",
    sheet: { nodes },
    piers: [
      { name: "P684", station: 0 },
      { name: "P685", station: 60 },
      { name: "P687", station: 120 },
    ],
    direction: 1,
    bcmLength: 120,
    statuses: ["Cast", "Ready", ...Array.from({ length: 10 }, () => "Not Cast" as const)],
  }
}

test("the fabrication summary is one landscape page of status boxes and the two latest-record graphs", () => {
  const pdf = Buffer.from(erectionHistoryPdf(report())).toString("latin1")
  assert.match(pdf, /FABRICATION STATUS SUMMARY/)
  assert.match(pdf, /VIA06/)
  assert.match(pdf, /P684_P687/)
  assert.match(pdf, /P684 to P687/)
  assert.match(pdf, /2026-11-24/)
  assert.match(pdf, /Cast \/ Survey Submitted/)
  assert.match(pdf, /Ready for Casting/)
  assert.match(pdf, /Not Cast/)
  assert.match(pdf, /This sheet provides a comprehensive overview of all segments during the casting progress/)
  assert.match(pdf, /fabrication status and the error status for each segment/)
  assert.match(pdf, /identifies new-cast segment/)
  assert.match(pdf, /Unit is in mm/)
  assert.match(pdf, /Helvetica-Oblique/)
  const statement = pdf.indexOf("comprehensive overview")
  const vertical = pdf.indexOf("VERTICAL ERECTION ERROR")
  const lateral = pdf.indexOf("LATERAL ERECTION ERROR")
  const prepared = pdf.indexOf("Prepared by")
  assert.ok(statement >= 0 && statement < vertical && vertical < lateral && lateral < prepared)
  assert.match(pdf, /Prepared by/)
  assert.match(pdf, /Checked by/)
  assert.match(pdf, /Approved by/)
  assert.equal(pdf.includes("\\( 2026-11-24 \\)"), true)
  assert.doesNotMatch(pdf, /Agha|Yongwoo|Sunglak/)
  assert.match(pdf, /VERTICAL ERECTION ERROR/)
  assert.match(pdf, /LATERAL ERECTION ERROR/)
  assert.match(pdf, /Erection Error \\\(mm\\\)/)
  assert.match(pdf, /X \\\(m\\\)/)
  assert.match(pdf, /\(P685\)/)
  const first = pdf.indexOf("P2-S00")
  const second = pdf.indexOf("P2-S01")
  assert.ok(first >= 0 && second > first)
  assert.equal(compactSegmentLabel("P2-S01"), "S01")
  assert.equal(compactSegmentLabel("P1_End"), "End")
  assert.doesNotMatch(pdf, /1\. Station/)
  assert.doesNotMatch(pdf, /Theoretical Elevation/)
  assert.doesNotMatch(pdf, /Construction Stage/)
  assert.doesNotMatch(pdf, /No survey measurements available/)
  assert.equal(pdf.includes("(0.0000)"), false)
  assert.equal(pdf.match(/\/Type \/Page\b/g)?.length, 1)
  const box = pdf.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/)
  assert.ok(box)
  assert.ok(Number(box?.[1]) > Number(box?.[2]))
  assert.equal(erectionHistoryPdfFilename("VIA06", "P684_P687"), "Fabrication_Status_Summary_VIA06_P684_P687.pdf")
  const rows = fabricationStatusRows(50, 277)
  assert.ok(rows.length >= 2 && rows.length <= 4)
  assert.deepEqual(rows.flat(), Array.from({ length: 50 }, (_, index) => index))
})

test("a BCM with no surveys keeps the status boxes and does not plot zeros", () => {
  const source = report()
  source.statuses = source.sheet.nodes.map(() => "Not Cast")
  for (const node of source.sheet.nodes) {
    node.errorZ = { west: null, center: null, east: null }
    node.errorY = { west: null, center: null, east: null }
    node.surveyedOn = ""
    node.stageName = ""
  }
  const pdf = Buffer.from(erectionHistoryPdf(source)).toString("latin1")
  assert.match(pdf, /No survey measurements available/)
  assert.match(pdf, /VERTICAL ERECTION ERROR/)
  assert.match(pdf, /LATERAL ERECTION ERROR/)
  assert.equal(pdf.match(/\/Type \/Page\b/g)?.length, 1)
  assert.equal(pdf.includes("(0.0000)"), false)
})
