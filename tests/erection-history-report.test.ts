import assert from "node:assert/strict"
import test from "node:test"
import { compactSegmentLabel, erectionHistoryPdf, erectionHistoryPdfFilename, fabricationDisplayRange, fabricationIntervalFills, fabricationStatusRows, fabricationToleranceAssessment, type ErectionHistoryReport } from "../src/lib/erection-history-report"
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
    targetX: surveyed ? triple(97.5, 100, 102.5) : blank,
    targetY: surveyed ? triple(199.9, 200, 200.1) : blank,
    targetZ: surveyed ? triple(25.554, 25.554, 25.554) : blank,
    surveyX: surveyed ? triple(97.5, 100, 102.5) : blank,
    surveyY: surveyed ? triple(-4.25, -0.001, 4.25) : blank,
    surveyZ: surveyed ? triple(25.55, 25.55, 25.55) : blank,
    errorX: surveyed ? triple(0, 0, 0) : blank,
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

test("the fabrication summary is one landscape page of the bridge elevation and the two latest-record graphs", () => {
  const pdf = Buffer.from(erectionHistoryPdf(report())).toString("latin1")
  assert.match(pdf, /FABRICATION STATUS SUMMARY/)
  assert.doesNotMatch(pdf, /VIA06/)
  assert.doesNotMatch(pdf, /P684_P687/)
  assert.doesNotMatch(pdf, /P684 to P687/)
  assert.doesNotMatch(pdf, /Project:/)
  assert.doesNotMatch(pdf, /Package:/)
  assert.doesNotMatch(pdf, /BCM:/)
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
  const vertical = pdf.indexOf("Vertical Alignment")
  const lateral = pdf.indexOf("Lateral Alignment")
  const prepared = pdf.indexOf("Prepared by")
  assert.ok(statement >= 0 && statement < vertical && vertical < lateral && lateral < prepared)
  assert.match(pdf, /Prepared by/)
  assert.match(pdf, /Checked by/)
  assert.match(pdf, /Approved by/)
  assert.match(pdf, /Date: 2026-11-24/)
  assert.doesNotMatch(pdf, /Agha|Yongwoo|Sunglak/)
  assert.equal(pdf.includes("VERTICAL ERECTION ERROR"), false)
  assert.equal(pdf.includes("LATERAL ERECTION ERROR"), false)
  assert.equal(pdf.includes("Erection Error"), false)
  assert.match(pdf, /Satisfies the fabrication tolerance of/)
  assert.match(pdf, /\+20 mm/)
  assert.match(pdf, /-20 mm/)
  assert.match(pdf, /X \\\(m\\\)/)
  assert.match(pdf, /\(P685\)/)
  assert.equal(pdf.includes("P2-S00"), false)
  assert.equal(pdf.includes("P2-S01"), false)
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

const piers = [{ station: 0 }, { station: 60 }, { station: 160 }, { station: 220 }]

test("green stops at the last completed joint and yellow is only the next approved interval", () => {
  const fills = fabricationIntervalFills(
    [
      { id: "P2-S01", x: 50.6, status: "Not Cast" },
      { id: "P2-S00", x: 55, status: "Cast" },
      { id: "P2", x: 60, status: "Cast" },
      { id: "P2-M00", x: 65, status: "Cast" },
      { id: "P2-M01", x: 69.4, status: "Not Cast" },
      { id: "P3-M01", x: 150.6, status: "Not Cast" },
      { id: "P3-M00", x: 155, status: "Ready" },
      { id: "P3", x: 160, status: "Cast" },
      { id: "P3-S00", x: 165, status: "Cast" },
      { id: "P3-S01", x: 169.4, status: "Not Cast" },
    ],
    ["P2", "P3"],
    piers,
    1,
    220,
  )
  assert.deepEqual(fills, ["Not Cast", "Cast", "Cast", "Not Cast", "Not Cast", "Not Cast", "Ready", "Cast", "Not Cast"])
})

test("a pier reference colors each direction on its own and does not cross an uncast joint", () => {
  const alone = fabricationIntervalFills(
    [
      { id: "P2-S00", x: 55, status: "Not Cast" },
      { id: "P2", x: 60, status: "Cast" },
      { id: "P2-M00", x: 65, status: "Not Cast" },
    ],
    ["P2"],
    piers,
    1,
    220,
  )
  assert.deepEqual(alone, ["Not Cast", "Not Cast"])
  const nextOnly = fabricationIntervalFills(
    [
      { id: "P2", x: 60, status: "Cast" },
      { id: "P2-M00", x: 65, status: "Ready" },
      { id: "P2-M01", x: 69.4, status: "Ready" },
    ],
    ["P2"],
    piers,
    1,
    220,
  )
  assert.deepEqual(nextOnly, ["Ready", "Not Cast"])
  const gap = fabricationIntervalFills(
    [
      { id: "P2", x: 60, status: "Cast" },
      { id: "P2-M00", x: 65, status: "Not Cast" },
      { id: "P2-M01", x: 69.4, status: "Cast" },
      { id: "P2-M02", x: 73.8, status: "Cast" },
    ],
    ["P2"],
    piers,
    1,
    220,
  )
  assert.deepEqual(gap, ["Not Cast", "Not Cast", "Not Cast"])
})

test("the bridge colors completed intervals green and the next approved interval yellow", () => {
  const source = report()
  source.sheet.nodes = [
    { ...source.sheet.nodes[0], id: "P2", label: "P2", stationX: 60 },
    { ...source.sheet.nodes[1], id: "P2-M00", label: "P2-M00", stationX: 65 },
    { ...source.sheet.nodes[2], id: "P2-M01", label: "P2-M01", stationX: 69.4 },
    { ...source.sheet.nodes[3], id: "P3-M00", label: "P3-M00", stationX: 155 },
    { ...source.sheet.nodes[0], id: "P3", label: "P3", stationX: 160 },
  ]
  source.statuses = ["Cast", "Cast", "Not Cast", "Ready", "Cast"]
  source.referenceIds = ["P2", "P3"]
  source.piers = [
    { name: "P1", station: 0 },
    { name: "P2", station: 60 },
    { name: "P3", station: 160 },
    { name: "P4", station: 220 },
  ]
  source.bcmLength = 220
  const pdf = Buffer.from(erectionHistoryPdf(source)).toString("latin1")
  assert.match(pdf, /0\.72 0\.87 0\.66 rg/)
  assert.match(pdf, /1\. 0\.9 0\.43 rg/)
  assert.equal(pdf.includes("P2-M00"), false)
  assert.match(pdf, /SIDE SPAN/)
  assert.match(pdf, /MAIN SPAN/)
  assert.equal(pdf.match(/\/Type \/Page\b/g)?.length, 1)
})

test("a BCM with no surveys keeps the page and does not plot zeros", () => {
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
  assert.match(pdf, /No submitted survey data available for assessment/)
  assert.match(pdf, /Vertical Alignment/)
  assert.match(pdf, /Lateral Alignment/)
  assert.equal(pdf.match(/\/Type \/Page\b/g)?.length, 1)
  assert.equal(pdf.includes("(0.0000)"), false)
})

test("tolerance text follows the submitted center errors and ignores blanks", () => {
  assert.equal(fabricationToleranceAssessment([4, -20, 20, null]).state, "within")
  assert.equal(fabricationToleranceAssessment([4, 20.1]).state, "exceeds")
  assert.equal(fabricationToleranceAssessment([-20.1, 1]).state, "exceeds")
  assert.equal(fabricationToleranceAssessment([null, undefined]).state, "none")
  assert.equal(fabricationToleranceAssessment([]).text, "No submitted survey data available for assessment.")
  const within = fabricationDisplayRange([1, -2])
  assert.ok(within.min <= -20 && within.max >= 20 && within.min === -within.max)
  const wide = fabricationDisplayRange([35, -4])
  assert.ok(wide.min <= -35 && wide.max >= 35 && wide.min === -wide.max)
})

test("each alignment is assessed on its own and a blank center is not zero", () => {
  const over = report()
  over.sheet.nodes[0].errorZ = { west: 1, center: 28, east: 1 }
  over.sheet.nodes[0].errorY = { west: 40, center: 2, east: 1 }
  const overPdf = Buffer.from(erectionHistoryPdf(over)).toString("latin1")
  const verticalAt = overPdf.indexOf("Vertical Alignment")
  const lateralAt = overPdf.indexOf("Lateral Alignment")
  assert.ok(verticalAt >= 0 && lateralAt > verticalAt)
  assert.ok(overPdf.indexOf("Exceeds", verticalAt) < lateralAt)
  assert.ok(overPdf.indexOf("Satisfies the fabrication tolerance", lateralAt) > lateralAt)
  const under = report()
  under.sheet.nodes[0].errorZ = { west: null, center: 4, east: -80 }
  under.sheet.nodes[0].errorY = { west: null, center: -24, east: null }
  const underPdf = Buffer.from(erectionHistoryPdf(under)).toString("latin1")
  const underVertical = underPdf.indexOf("Vertical Alignment")
  const underLateral = underPdf.indexOf("Lateral Alignment")
  assert.ok(underPdf.indexOf("Satisfies the fabrication tolerance", underVertical) > underVertical)
  assert.ok(underPdf.indexOf("Satisfies the fabrication tolerance", underVertical) < underLateral)
  assert.ok(underPdf.indexOf("Exceeds", underLateral) > underLateral)
  assert.equal(underPdf.includes("(0.0000)"), false)
})
