import assert from "node:assert/strict"
import test from "node:test"
import ExcelJS from "exceljs"
import { applyControlLineState } from "../src/lib/control-line"
import { applyCastingReferences } from "../src/lib/geometry/casting-reference"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { layoutMethodB, nodeStorageId } from "../src/lib/geometry/method-b"
import { alignmentTangent } from "../src/lib/geometry/span"
import { leftNormal } from "../src/lib/geometry/casting-reference"
import { CASTING_TAB_LABELS, MAIN_MENU_LABELS, PREPARATION_TAB_LABELS } from "../src/lib/navigation"
import { applySaved, applySettingOut, freshState } from "../src/lib/model"
import { settingOutPdf, settingOutWorkbook } from "../src/lib/setting-out-report"
import {
  adjustedElevation,
  applySettingOutState,
  approvedAdjustmentMm,
  approvedCamberByNode,
  buildSettingOutTable,
  settingOutChanged,
  settingOutExportBlock,
  settingOutFileName,
  settingOutReport,
} from "../src/lib/setting-out"
import { buildProfile } from "../src/lib/geometry/vertical"

function ip(x: number, y: number, r = 0) {
  return { x, y, r, l1: 0, l2: 0 }
}

function straightFrame() {
  const geom = buildAlignment([ip(0, 0), ip(400, 0)])
  const profile = buildProfile([
    { station: 0, level: 31.459, lvc: 0 },
    { station: 400, level: 33.459, lvc: 0 },
  ])
  const laid = layoutMethodB({
    piers: [
      { name: "P1", station: 0 },
      { name: "P2", station: 100 },
      { name: "P3", station: 200 },
      { name: "P4", station: 300 },
    ],
    gap: 0,
    segments: [
      { label: "P1_End", length: 100 },
      { label: "P2", length: 100 },
      { label: "P3", length: 100 },
    ],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P4_End",
  })
  const key = "P1::P4"
  const ids = laid.joints.map((_, index) => nodeStorageId(key, index, laid.joints.length))
  const references = { first: [ids[1]], assign: { [ids[0]]: ids[1] } }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  return { geom, laid: oriented, ids, references, key }
}

test("Casting Control gains Setting Out Coordinates and Preparation tabs stay in place", () => {
  assert.deepEqual(MAIN_MENU_LABELS, ["BC Geometry Control", "Data Manager", "Preparation for Casting", "Casting Control", "Cast & Survey"])
  assert.deepEqual(PREPARATION_TAB_LABELS, ["Information", "Alignment", "Span", "Segment", "Construction Stage Deflection", "Control Line"])
  assert.deepEqual(CASTING_TAB_LABELS, ["Setting Out Coordinates", "Erection Control and Survey History", "F/T Setting Target"])
})

test("global coordinates match the segment control points and labels replace row numbers", () => {
  const { geom, laid, ids, references } = straightFrame()
  const table = buildSettingOutTable({
    labels: laid.nodes.map((node) => node.label),
    joints: laid.joints,
    ids,
    references,
    geom,
    adjustmentMm: 0,
  })
  assert.deepEqual(table.nodes.map((node) => node.label), ["P1_End", "P2", "P3", "P4_End"])
  table.nodes.forEach((node, index) => {
    const joint = laid.joints[index]
    assert.equal(node.global.center.x, joint.center.x)
    assert.equal(node.global.center.y, joint.center.y)
    assert.equal(node.global.east.x, joint.east.x)
    assert.equal(node.global.west.y, joint.west.y)
    assert.equal(node.global.center.z, joint.z)
  })
})

test("local coordinates use the assigned reference and keep signs on both sides", () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: [ids[1]], assign: { [ids[0]]: ids[1], [ids[2]]: ids[1], [ids[3]]: ids[1] } }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  const table = buildSettingOutTable({ labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 })
  const origin = table.nodes[1]
  assert.equal(origin.localReady, true)
  assert.ok(Math.abs((origin.local?.center.x || 0)) < 1e-9)
  assert.ok(Math.abs((origin.local?.center.y || 0)) < 1e-9)
  assert.ok((table.nodes[0].local?.center.x || 0) < -50)
  assert.ok((table.nodes[2].local?.center.x || 0) > 50)
  assert.ok((table.nodes[3].local?.center.x || 0) > 100)
  const tangent = alignmentTangent(geom, oriented.joints[1].station)
  const normal = leftNormal(tangent)
  assert.ok(tangent && normal)
  assert.ok(Math.abs(tangent.x * normal.x + tangent.y * normal.y) < 1e-9)
  const east = table.nodes[1].local?.east
  assert.ok(east && Math.abs((east.y || 0) - 2.5) < 1e-6)
  assert.ok(Math.abs(east.x || 0) < 1e-6)
})

test("a curved alignment projects local X on the reference tangent", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, 200)])
  const arc = (100 * Math.PI) / 2
  const profile = buildProfile([{ station: 0, level: 20, lvc: 0 }, { station: 400, level: 22, lvc: 0 }])
  const laid = layoutMethodB({
    piers: [{ name: "P1", station: 100 }, { name: "P2", station: 100 + arc }],
    gap: 0,
    segments: [{ label: "P1_End", length: arc }],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P2",
  })
  const ids = laid.joints.map((_, index) => nodeStorageId("P1::P2", index, laid.joints.length))
  const references = { first: [ids[0]], assign: { [ids[1]]: ids[0] } }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  const table = buildSettingOutTable({ labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 })
  const stationDelta = oriented.joints[1].station - oriented.joints[0].station
  const localX = table.nodes[1].local?.center.x || 0
  assert.ok(Math.abs(localX) > 1)
  assert.ok(Math.abs(localX - stationDelta) > 1)
  assert.equal(table.nodes[1].local?.center.z, table.nodes[1].global.center.z)
})

test("elevation adjustment changes only Z and is stored per BCM", () => {
  assert.equal(adjustedElevation(31.459, 0), 31.459)
  assert.ok(Math.abs(adjustedElevation(31.459, 10)! - 31.469) < 1e-12)
  assert.ok(Math.abs(adjustedElevation(31.459, -10)! - 31.449) < 1e-12)
  assert.ok(Math.abs(adjustedElevation(31.459, 2.5)! - 31.4615) < 1e-12)
  const { geom, laid, ids, references } = straightFrame()
  const base = buildSettingOutTable({ labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 0 })
  const raised = buildSettingOutTable({ labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 10 })
  assert.equal(raised.nodes[0].global.center.x, base.nodes[0].global.center.x)
  assert.equal(raised.nodes[0].global.center.y, base.nodes[0].global.center.y)
  assert.ok(Math.abs((raised.nodes[0].global.center.z || 0) - (base.nodes[0].global.center.z || 0) - 0.01) < 1e-12)
  assert.equal(raised.nodes[0].global.east.z, raised.nodes[0].global.center.z)
  assert.equal(raised.nodes[1].local?.center.z, raised.nodes[1].global.west.z)
  const first = applySettingOutState({ group: 1, byGroup: { "P1::P4": { adjustmentMm: 10 }, "P4::P7": { adjustmentMm: -5 } } }, { group: 0, byGroup: {} })
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(approvedAdjustmentMm(first.settingOut, "P1::P4"), 10)
  assert.equal(approvedAdjustmentMm(first.settingOut, "P4::P7"), -5)
  assert.equal(approvedAdjustmentMm(first.settingOut, "P9::P12"), 0)
  assert.equal(settingOutChanged({ group: 1, byGroup: { "P1::P4": { adjustmentMm: 12 } } }, first.settingOut), true)
  const blocked = applySettingOutState({ group: 0, byGroup: { "P1::P4": { adjustmentMm: Number.NaN } } }, first.settingOut)
  assert.equal(blocked.ok, false)
  if (!blocked.ok) assert.equal(blocked.settingOut.byGroup["P1::P4"].adjustmentMm, 10)
})

test("Apply and refresh keep the BCM adjustment and leave the other engineering records", () => {
  const base = freshState()
  const segment = structuredClone(base.segment)
  const deflection = structuredClone(base.constructionDeflection)
  const control = structuredClone(base.controlLine)
  const horizontal = structuredClone(base.horizontal)
  const applied = applySettingOut({ ...base, settingOut: { group: 1, byGroup: { "P684::P687": { adjustmentMm: -2.5 } } } }, base)
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  assert.deepEqual(applied.state.segment, segment)
  assert.deepEqual(applied.state.constructionDeflection, deflection)
  assert.deepEqual(applied.state.controlLine, control)
  assert.deepEqual(applied.state.horizontal, horizontal)
  const loaded = applySaved(JSON.parse(JSON.stringify({ ...applied.state, horizontal: applied.state.horizontal, vertical: applied.state.vertical })), freshState())
  assert.equal(loaded?.settingOut.byGroup["P684::P687"].adjustmentMm, -2.5)
  assert.equal(settingOutChanged(loaded?.settingOut, applied.state.settingOut), false)
})

test("a missing or stale reference is identified and local export is blocked", () => {
  const { geom, laid, ids } = straightFrame()
  const missing = buildSettingOutTable({
    labels: laid.nodes.map((node) => node.label),
    joints: laid.joints,
    ids,
    references: { first: [ids[1]], assign: {} },
    geom,
    adjustmentMm: 0,
  })
  assert.equal(missing.nodes[1].localReady, true)
  assert.equal(missing.nodes[0].local, null)
  assert.equal(missing.nodes[0].global.center.x, laid.joints[0].center.x)
  assert.match(missing.notes.join(" "), /P1_End/)
  assert.match(settingOutExportBlock(false, "local", missing), /not exported/)
  assert.equal(settingOutExportBlock(false, "global", missing), "")
  const stale = buildSettingOutTable({
    labels: laid.nodes.map((node) => node.label),
    joints: laid.joints,
    ids,
    references: { first: [], assign: { [ids[0]]: ids[1] } },
    geom,
    adjustmentMm: 0,
  })
  assert.match(stale.notes.join(" "), /Reassign the reference for P1_End/)
  assert.match(settingOutExportBlock(true, "global", missing), /Click Apply/)
})

test("PDF and Excel reports carry the selected mode and numeric coordinates", async () => {
  const { geom, laid, ids, references } = straightFrame()
  const table = buildSettingOutTable({ labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 10 })
  const report = settingOutReport({
    projectName: "VIA06",
    packageName: "P684_P687",
    bcmLabel: "P684 to P687",
    mode: "global",
    adjustmentMm: 10,
    generatedAt: new Date("2026-11-16T00:00:00.000Z"),
    piers: laid.piers,
    table,
  })
  assert.equal(settingOutFileName("VIA06", "P684_P687", "P684", "P687", "global", "pdf"), "VIA06_P684_P687_P684_P687_Global_SettingOut.pdf")
  assert.equal(settingOutFileName("VIA06", "P684_P687", "P684", "P687", "local", "xlsx"), "VIA06_P684_P687_P684_P687_Local_SettingOut.xlsx")
  const pdf = Buffer.from(settingOutPdf(report)).toString("latin1")
  assert.match(pdf, /Setting Out Coordinates/)
  assert.match(pdf, /31\.4690/)
  assert.match(pdf, /VIA06/)
  assert.match(pdf, /P684_P687/)
  assert.match(pdf, /Coordinate System: Global/)
  assert.match(pdf, /10\.000/)
  assert.match(pdf, /P1_End/)
  assert.match(pdf, /P4_End/)
  const localReport = settingOutReport({
    projectName: "VIA06",
    packageName: "P684_P687",
    bcmLabel: "P684 to P687",
    mode: "local",
    adjustmentMm: 10,
    generatedAt: new Date("2026-11-16T00:00:00.000Z"),
    piers: laid.piers,
    table,
  })
  const localPdf = Buffer.from(settingOutPdf(localReport)).toString("latin1")
  assert.match(localPdf, /Coordinate System: Local/)
  const bytes = await settingOutWorkbook(report)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(bytes))
  const sheet = workbook.getWorksheet("Setting Out Coordinates")
  assert.ok(sheet)
  assert.match(String(sheet.getCell("A1").value), /Setting Out Coordinates/)
  assert.match(String(sheet.getCell("A2").value), /VIA06/)
  assert.match(String(sheet.getCell("A5").value), /Global/)
  const labelColumn = sheet.getColumn(1).values.map((value) => String(value ?? ""))
  assert.ok(labelColumn.includes("P2"))
  const p2Row = labelColumn.findLastIndex((value) => value === "P2")
  const centerX = sheet.getRow(p2Row).getCell(2)
  assert.equal(centerX.type, ExcelJS.ValueType.Number)
  assert.equal(centerX.value, table.nodes[1].global.center.x)
  assert.equal(centerX.numFmt, "0.0000")
  const centerZ = sheet.getRow(p2Row).getCell(4)
  assert.equal(centerZ.value, table.nodes[1].global.center.z)
})

test("approved camber is added to setting-out Z and leaves X, Y, and pier elevations unchanged", async () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: [ids[0]], assign: { [ids[1]]: ids[0], [ids[2]]: ids[0], [ids[3]]: ids[0] } }
  const joints = laid.joints.map((joint, index) => (index === 0 ? { ...joint, z: 24.1782 } : joint))
  const labels = laid.nodes.map((node) => node.label)
  const pierZ = laid.piers.map((pier) => pier.z)
  const input = { labels, joints, ids, references, geom, adjustmentMm: 50 }
  const base = buildSettingOutTable(input)
  const cambers = [4, -3, 0, 0.001]
  const table = buildSettingOutTable({ ...input, approvedCambers: cambers })
  assert.equal(adjustedElevation(24.1782, 50)?.toFixed(4), "24.2282")
  assert.equal(base.nodes[0].global.center.z?.toFixed(4), "24.2282")
  assert.equal(table.nodes[0].global.center.z?.toFixed(4), "24.2322")
  assert.ok(Math.abs((table.nodes[0].global.center.z || 0) - (24.1782 + 50 / 1000 + 4 / 1000)) < 1e-12)
  assert.ok(Math.abs((table.nodes[0].global.center.z || 0) - (base.nodes[0].global.center.z || 0) - 0.004) < 1e-12)
  assert.ok(Math.abs((table.nodes[1].global.center.z || 0) - (base.nodes[1].global.center.z || 0) + 3 / 1000) < 1e-12)
  assert.equal(table.nodes[2].global.center.z, base.nodes[2].global.center.z)
  assert.ok(Math.abs((table.nodes[3].global.center.z || 0) - (base.nodes[3].global.center.z || 0) - 0.001 / 1000) < 1e-12)
  const negative = buildSettingOutTable({ ...input, approvedCambers: [-0.001, 0, 0, 0] })
  assert.ok(Math.abs((negative.nodes[0].global.center.z || 0) - (base.nodes[0].global.center.z || 0) + 0.001 / 1000) < 1e-12)
  assert.notEqual(negative.nodes[0].global.center.z, base.nodes[0].global.center.z)
  table.nodes.forEach((node, index) => {
    const plain = base.nodes[index]
    assert.equal(node.global.east.z, node.global.center.z)
    assert.equal(node.global.west.z, node.global.center.z)
    assert.equal(node.local?.center.z, node.global.center.z)
    assert.equal(node.local?.east.z, node.global.center.z)
    assert.equal(node.local?.west.z, node.global.center.z)
    for (const side of ["center", "east", "west"] as const) {
      assert.equal(node.global[side].x, plain.global[side].x)
      assert.equal(node.global[side].y, plain.global[side].y)
      assert.equal(node.local?.[side].x, plain.local?.[side].x)
      assert.equal(node.local?.[side].y, plain.local?.[side].y)
    }
  })
  assert.deepEqual(laid.piers.map((pier) => pier.z), pierZ)
  assert.ok(Math.abs((laid.piers[0].z || 0) - 31.459) < 1e-9)
  const report = settingOutReport({
    projectName: "VIA06",
    packageName: "P684_P687",
    bcmLabel: "P684 to P687",
    mode: "global",
    adjustmentMm: 50,
    generatedAt: new Date("2026-11-18T00:00:00.000Z"),
    piers: laid.piers,
    table,
  })
  assert.equal(report.piers[0].z, laid.piers[0].z)
  assert.equal(report.nodes[0].center.z, table.nodes[0].global.center.z)
  assert.equal(report.nodes[0].east.z, table.nodes[0].global.east.z)
  assert.equal(report.nodes[0].west.z, table.nodes[0].global.west.z)
  assert.match(Buffer.from(settingOutPdf(report)).toString("latin1"), /24\.2322/)
  const localReport = settingOutReport({
    projectName: "VIA06",
    packageName: "P684_P687",
    bcmLabel: "P684 to P687",
    mode: "local",
    adjustmentMm: 50,
    generatedAt: new Date("2026-11-18T00:00:00.000Z"),
    piers: laid.piers,
    table,
  })
  assert.equal(localReport.nodes[0].center.z, table.nodes[0].local?.center.z)
  assert.match(Buffer.from(settingOutPdf(localReport)).toString("latin1"), /24\.2322/)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await settingOutWorkbook(report)))
  const sheet = workbook.getWorksheet("Setting Out Coordinates")
  assert.ok(sheet)
  const labelColumn = sheet.getColumn(1).values.map((value) => String(value ?? ""))
  const nodeRow = labelColumn.findLastIndex((value) => value === "P1_End")
  assert.equal(sheet.getRow(nodeRow).getCell(4).value, table.nodes[0].global.center.z)
  assert.equal(sheet.getRow(nodeRow).getCell(7).value, table.nodes[0].global.east.z)
  assert.equal(sheet.getRow(nodeRow).getCell(10).value, table.nodes[0].global.west.z)
  const pierRow = labelColumn.findIndex((value) => value === "P1")
  assert.equal(sheet.getRow(pierRow).getCell(4).value, laid.piers[0].z)
})

test("missing approved camber stays blank and zero camber stays exactly zero", () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: [ids[0]], assign: { [ids[1]]: ids[0], [ids[2]]: ids[0], [ids[3]]: ids[0] } }
  const labels = laid.nodes.map((node) => node.label)
  const input = { labels, joints: laid.joints, ids, references, geom, adjustmentMm: 50 }
  assert.equal(approvedCamberByNode(undefined, ids), null)
  assert.equal(approvedCamberByNode({ nodes: [] }, ids), null)
  const none = buildSettingOutTable(input)
  const explicit = buildSettingOutTable({ ...input, approvedCambers: null })
  const zeros = buildSettingOutTable({ ...input, approvedCambers: [0, 0, 0, 0] })
  assert.equal(none.nodes[0].global.center.z, explicit.nodes[0].global.center.z)
  assert.equal(zeros.nodes[0].global.center.z, none.nodes[0].global.center.z)
  const saved = { nodes: ids.map((id, index) => ({ id, camber: index === 1 ? null : 4 })) }
  const aligned = approvedCamberByNode(saved, ids)
  assert.ok(aligned)
  assert.equal(aligned?.[0], 4)
  assert.equal(aligned?.[1], null)
  const table = buildSettingOutTable({ ...input, approvedCambers: aligned })
  assert.equal(table.nodes[1].global.center.z, null)
  assert.equal(table.nodes[1].global.east.z, null)
  assert.equal(table.nodes[1].global.west.z, null)
  assert.equal(table.nodes[1].local?.center.z, null)
  assert.equal(table.nodes[1].global.center.x, laid.joints[1].center.x)
  assert.equal(table.nodes[1].global.center.y, laid.joints[1].center.y)
  assert.match(table.notes.join(" "), /Camber for P2 is missing and needs review/)
  assert.equal(table.nodes[0].global.center.z?.toFixed(4), ((laid.joints[0].z || 0) + 50 / 1000 + 4 / 1000).toFixed(4))
  table.nodes.forEach((node) => {
    for (const side of ["center", "east", "west"] as const) {
      const z = node.global[side].z
      assert.ok(z == null || Number.isFinite(z))
    }
  })
  const unmatched = approvedCamberByNode({ nodes: [{ id: "other::bcm#0", camber: 4 }] }, ids)
  assert.ok(unmatched?.every((value) => value == null))
  const review = buildSettingOutTable({ ...input, approvedCambers: unmatched })
  assert.equal(review.nodes[0].global.center.z, null)
  assert.match(review.notes.join(" "), /Camber for P1_End is missing and needs review/)
})

test("setting-out camber follows the approved record for each BCM and project", () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: [ids[0]], assign: { [ids[1]]: ids[0], [ids[2]]: ids[0], [ids[3]]: ids[0] } }
  const joints = laid.joints.map((joint, index) => (index === 0 ? { ...joint, z: 24.1782 } : joint))
  const labels = laid.nodes.map((node) => node.label)
  const row = (camber: number) => ids.map((id, index) => ({ id, camber: index === 0 ? camber : 0 }))
  const approved = { nodes: row(4) }
  const draft = { nodes: row(8) }
  assert.equal(approvedCamberByNode(approved, ids)?.[0], 4)
  assert.equal(approvedCamberByNode(draft, ids)?.[0], 8)
  const usingApproved = buildSettingOutTable({
    labels, joints, ids, references, geom, adjustmentMm: 50, approvedCambers: approvedCamberByNode(approved, ids),
  })
  assert.equal(usingApproved.nodes[0].global.center.z?.toFixed(4), "24.2322")
  const applied = applyControlLineState(
    { group: 0, byGroup: { "P684::P687": { nodes: row(8) }, "P685::P688": { nodes: row(-6) } } },
    { group: 0, byGroup: { "P684::P687": approved } },
  )
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  const savedP684 = approvedCamberByNode(applied.controlLine.byGroup["P684::P687"], ids)
  const savedP685 = approvedCamberByNode(applied.controlLine.byGroup["P685::P688"], ids)
  assert.equal(savedP684?.[0], 8)
  assert.equal(savedP685?.[0], -6)
  const p684 = buildSettingOutTable({ labels, joints, ids, references, geom, adjustmentMm: 50, approvedCambers: savedP684 })
  const p685 = buildSettingOutTable({ labels, joints, ids, references, geom, adjustmentMm: 50, approvedCambers: savedP685 })
  assert.equal(p684.nodes[0].global.center.z?.toFixed(4), (24.1782 + 50 / 1000 + 8 / 1000).toFixed(4))
  assert.ok(Math.abs((p685.nodes[0].global.center.z || 0) - (24.1782 + 50 / 1000 - 6 / 1000)) < 1e-12)
  assert.notEqual(p684.nodes[0].global.center.z, p685.nodes[0].global.center.z)
  const north = freshState()
  north.info = { ...north.info, projectName: "North", packageName: "Same" }
  north.controlLine = { group: 0, byGroup: { "P684::P687": { nodes: row(4) } } }
  const south = freshState()
  south.info = { ...south.info, projectName: "South", packageName: "Same" }
  south.controlLine = { group: 0, byGroup: { "P684::P687": { nodes: row(9) } } }
  const loadedNorth = applySaved(JSON.parse(JSON.stringify(north)), freshState())
  const loadedSouth = applySaved(JSON.parse(JSON.stringify(south)), freshState())
  assert.equal(approvedCamberByNode(loadedNorth?.controlLine.byGroup["P684::P687"], ids)?.[0], 4)
  assert.equal(approvedCamberByNode(loadedSouth?.controlLine.byGroup["P684::P687"], ids)?.[0], 9)
  const northTable = buildSettingOutTable({
    labels, joints, ids, references, geom, adjustmentMm: 0, approvedCambers: approvedCamberByNode(loadedNorth?.controlLine.byGroup["P684::P687"], ids),
  })
  const southTable = buildSettingOutTable({
    labels, joints, ids, references, geom, adjustmentMm: 0, approvedCambers: approvedCamberByNode(loadedSouth?.controlLine.byGroup["P684::P687"], ids),
  })
  assert.ok(Math.abs((northTable.nodes[0].global.center.z || 0) - (24.1782 + 4 / 1000)) < 1e-12)
  assert.ok(Math.abs((southTable.nodes[0].global.center.z || 0) - (24.1782 + 9 / 1000)) < 1e-12)
})
