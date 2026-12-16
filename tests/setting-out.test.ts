import assert from "node:assert/strict"
import test from "node:test"
import ExcelJS from "exceljs"
import { applyControlLineState } from "../src/lib/control-line"
import { applyCastingReferences, leftNormal } from "../src/lib/geometry/casting-reference"
import { alignmentTangent } from "../src/lib/geometry/span"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { layoutMethodB, nodeStorageId } from "../src/lib/geometry/method-b"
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
  const references = {
    first: [ids[0], ids[1], ids[2], ids[3]],
    assign: { [ids[0]]: ids[0], [ids[3]]: ids[3] },
  }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  return { geom, laid: oriented, ids, references, key }
}

function withMethodLocalX<T extends object>(input: T, laid: { localX: (number | null)[] }): T & { methodLocalX: (number | null)[] } {
  return { ...input, methodLocalX: laid.localX }
}

test("Casting Control gains Setting Out Coordinates and Preparation tabs stay in place", () => {
  assert.deepEqual(MAIN_MENU_LABELS, ["BC Geometry Control", "Data Manager", "Preparation for Casting", "Casting Control", "Cast & Survey"])
  assert.deepEqual(PREPARATION_TAB_LABELS, ["Information", "Alignment", "Span", "Segment", "Construction Stage Deflection", "Control Line"])
  assert.deepEqual(CASTING_TAB_LABELS, ["Setting Out Coordinates", "Erection Control and Survey History", "F/T Setting Target"])
})

test("global coordinates match the segment control points and labels replace row numbers", () => {
  const { geom, laid, ids, references } = straightFrame()
  const table = buildSettingOutTable(
    withMethodLocalX(
      {
        labels: laid.nodes.map((node) => node.label),
        joints: laid.joints,
        ids,
        references,
        geom,
        adjustmentMm: 0,
      },
      laid,
    ),
  )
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

function referenceLocalYProjection(
  geom: unknown,
  joints: ReturnType<typeof layoutMethodB>["joints"],
  refIndex: number,
  point: { x: number; y: number },
) {
  const origin = joints[refIndex].center!
  const normal = leftNormal(alignmentTangent(geom, joints[refIndex].station))!
  return (point.x - origin.x) * normal.x + (point.y - origin.y) * normal.y
}

function curveFourNodeFrame() {
  const geom = buildAlignment([ip(0, 0), ip(200, 0, 100), ip(200, 200)])
  const arc = (100 * Math.PI) / 2
  const profile = buildProfile([
    { station: 0, level: 30, lvc: 0 },
    { station: 400, level: 32, lvc: 0 },
  ])
  const laid = layoutMethodB({
    piers: [
      { name: "P1", station: 100 },
      { name: "P2", station: 100 + arc / 2 },
      { name: "P3", station: 100 + arc },
      { name: "P4", station: 100 + arc + 20 },
    ],
    gap: 0,
    segments: [
      { label: "P1_End", length: arc / 2 },
      { label: "P2", length: arc / 2 },
      { label: "P3", length: 20 },
    ],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P4_End",
  })
  const ids = laid.joints.map((_, index) => nodeStorageId("P1::P4", index, laid.joints.length))
  return { geom, laid, ids, arc }
}

test("local Y uses the Segment reference with East positive and West negative", () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: [ids[1]], assign: { [ids[0]]: ids[1], [ids[2]]: ids[1], [ids[3]]: ids[1] } }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 },
      oriented,
    ),
  )
  oriented.localX.forEach((value, index) => {
    assert.equal(table.nodes[index].localReady, true)
    assert.equal(table.nodes[index].local?.center.x, value)
    assert.equal(table.nodes[index].local?.east.x, value)
    assert.equal(table.nodes[index].local?.west.x, value)
    assert.ok(Math.abs(table.nodes[index].local?.center.y ?? 999) < 1e-9)
    assert.ok(Math.abs((table.nodes[index].local?.east.y ?? 0) - 2.5) < 1e-6)
    assert.ok(Math.abs((table.nodes[index].local?.west.y ?? 0) + 2.5) < 1e-6)
  })
})

test("local Y follows asymmetric East and West offsets on each node", () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: ids, assign: {} }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 3, westOffset: 1.75 })
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 },
      oriented,
    ),
  )
  assert.equal(table.nodes[1].localReady, true)
  const joint = oriented.joints[1]
  assert.ok(joint.center && joint.east && joint.west)
  assert.ok(Math.abs((table.nodes[1].local?.east.y ?? 0) - referenceLocalYProjection(geom, oriented.joints, 1, joint.east)) < 1e-6)
  assert.ok(Math.abs((table.nodes[1].local?.west.y ?? 0) - referenceLocalYProjection(geom, oriented.joints, 1, joint.west)) < 1e-6)
})

test("local Y on a curved alignment keeps first Center at zero and later Centers off the axis", () => {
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
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  assert.equal(table.nodes[0].localReady, true)
  assert.equal(table.nodes[1].localReady, true)
  assert.ok(Math.abs(table.nodes[0].local?.center.y ?? 999) < 1e-6)
  const joint = oriented.joints[1]
  const expectedCenter = referenceLocalYProjection(geom, oriented.joints, 0, joint.center!)
  assert.ok(Math.abs(expectedCenter) > 0.05)
  assert.ok(Math.abs((table.nodes[1].local?.center.y ?? 0) - expectedCenter) < 1e-6)
  assert.ok(Math.abs((table.nodes[1].local?.east.y ?? 0) - referenceLocalYProjection(geom, oriented.joints, 0, joint.east!)) < 1e-6)
  assert.ok(Math.abs((table.nodes[1].local?.west.y ?? 0) - referenceLocalYProjection(geom, oriented.joints, 0, joint.west!)) < 1e-6)
  assert.ok((table.nodes[1].local?.east.y ?? 0) - (table.nodes[1].local?.center.y ?? 0) > 1e-6)
})

test("local Y keeps each First reference at zero Y on a curved four-node BCM", () => {
  const { geom, laid, ids } = curveFourNodeFrame()
  const references = { first: [ids[0], ids[1], ids[2], ids[3]], assign: {} }
  const oriented = applyCastingReferences({ layout: laid, geom, references, ids, eastOffset: 2.5, westOffset: 2.5 })
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  for (const index of [0, 1, 2, 3]) {
    assert.equal(table.nodes[index].localReady, true)
    assert.ok(Math.abs(table.nodes[index].local?.center.y ?? 999) < 1e-6, `First node ${index} center Y`)
    const joint = oriented.joints[index]
    assert.ok(Math.abs((table.nodes[index].local?.east.y ?? 0) - referenceLocalYProjection(geom, oriented.joints, index, joint.east!)) < 1e-6)
    assert.ok(Math.abs((table.nodes[index].local?.west.y ?? 0) - referenceLocalYProjection(geom, oriented.joints, index, joint.west!)) < 1e-6)
  }
})

test("local Y respects dependent assignments to P2 and P3 on a curved BCM", () => {
  const { geom, laid, ids } = curveFourNodeFrame()
  const toP2 = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[1], ids[2]], assign: { [ids[0]]: ids[1], [ids[3]]: ids[1] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  const tableP2 = buildSettingOutTable(
    withMethodLocalX(
      {
        labels: toP2.nodes.map((node) => node.label),
        joints: toP2.joints,
        ids,
        references: { first: [ids[1], ids[2]], assign: { [ids[0]]: ids[1], [ids[3]]: ids[1] } },
        geom,
        adjustmentMm: 0,
      },
      laid,
    ),
  )
  assert.ok(Math.abs(tableP2.nodes[1].local?.center.y ?? 999) < 1e-6)
  const p1Center = referenceLocalYProjection(geom, toP2.joints, 1, toP2.joints[0].center!)
  assert.ok(Math.abs(p1Center) > 0.02)
  assert.ok(Math.abs((tableP2.nodes[0].local?.center.y ?? 0) - p1Center) < 1e-6)

  const toP3 = applyCastingReferences({
    layout: laid,
    geom,
    references: { first: [ids[1], ids[2]], assign: { [ids[0]]: ids[2] } },
    ids,
    eastOffset: 2.5,
    westOffset: 2.5,
  })
  const tableP3 = buildSettingOutTable(
    withMethodLocalX(
      {
        labels: toP3.nodes.map((node) => node.label),
        joints: toP3.joints,
        ids,
        references: { first: [ids[1], ids[2]], assign: { [ids[0]]: ids[2] } },
        geom,
        adjustmentMm: 0,
      },
      laid,
    ),
  )
  const p1ViaP3 = referenceLocalYProjection(geom, toP3.joints, 2, toP3.joints[0].center!)
  assert.ok(Math.abs((tableP3.nodes[0].local?.center.y ?? 0) - p1ViaP3) < 1e-6)
  assert.ok(Math.abs(p1Center - p1ViaP3) > 0.05)
  assert.ok(Math.abs(tableP3.nodes[2].local?.center.y ?? 999) < 1e-6)
})

test("local Y stays blank when a Segment reference assignment is missing", () => {
  const { geom, laid, ids, references } = straightFrame()
  const partial = { first: [ids[1]], assign: {} }
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references: partial, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  assert.equal(table.nodes[1].localReady, true)
  assert.equal(table.nodes[0].localReady, false)
  assert.equal(table.nodes[2].localReady, false)
  assert.match(table.notes.join(" "), /Reference Node assignment/)
  assert.match(settingOutExportBlock(false, "local", table), /Segment reference/)
})

test("local X uses Method B X (m) on a curved alignment, not tangent station offset", () => {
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
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: oriented.nodes.map((node) => node.label), joints: oriented.joints, ids, references, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  assert.equal(table.nodes[1].local?.center.x, laid.localX[1])
  assert.equal(table.nodes[1].local?.east.x, laid.localX[1])
  assert.notEqual(table.nodes[1].local?.center.x, oriented.joints[1].station - oriented.joints[0].station)
  assert.equal(table.nodes[1].local?.center.z, table.nodes[1].global.center.z)
})

test("elevation adjustment changes only Z and is stored per BCM", () => {
  assert.equal(adjustedElevation(31.459, 0), 31.459)
  assert.ok(Math.abs(adjustedElevation(31.459, 10)! - 31.469) < 1e-12)
  assert.ok(Math.abs(adjustedElevation(31.459, -10)! - 31.449) < 1e-12)
  assert.ok(Math.abs(adjustedElevation(31.459, 2.5)! - 31.4615) < 1e-12)
  const { geom, laid, ids, references } = straightFrame()
  const base = buildSettingOutTable(
    withMethodLocalX(
      { labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  const raised = buildSettingOutTable(
    withMethodLocalX(
      { labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 10 },
      laid,
    ),
  )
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

test("missing or degenerate control points block local Y and exports", () => {
  const { geom, laid, ids, references } = straightFrame()
  const complete = buildSettingOutTable(
    withMethodLocalX(
      { labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  assert.equal(complete.nodes[0].localReady, true)
  assert.equal(settingOutExportBlock(false, "local", complete), "")

  const joints = laid.joints.map((joint, index) => (index === 0 ? { ...joint, center: null } : joint))
  const degenerate = buildSettingOutTable(
    withMethodLocalX(
      { labels: laid.nodes.map((node) => node.label), joints, ids, references, geom, adjustmentMm: 0 },
      laid,
    ),
  )
  assert.equal(degenerate.nodes[0].localReady, false)
  assert.match(degenerate.notes.join(" "), /Center/)
  assert.match(settingOutExportBlock(false, "local", degenerate), /Segment reference/)
  assert.equal(settingOutExportBlock(false, "global", degenerate), "")
  assert.match(settingOutExportBlock(true, "global", complete), /Click Apply/)
})

test("PDF and Excel reports carry the selected mode and numeric coordinates", async () => {
  const { geom, laid, ids, references } = straightFrame()
  const table = buildSettingOutTable(
    withMethodLocalX(
      { labels: laid.nodes.map((node) => node.label), joints: laid.joints, ids, references, geom, adjustmentMm: 10 },
      laid,
    ),
  )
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
  assert.match(pdf, /SETTING OUT COORDINATES/)
  assert.match(pdf, /Pier Coordinates/)
  assert.match(pdf, /Control Point Layout/)
  assert.match(pdf, /Increasing Chainage/)
  assert.match(pdf, /Global Control Points Coordinate/)
  assert.match(pdf, /CONFIRM BY/)
  assert.match(pdf, /ENVICO/)
  assert.match(pdf, /31\.4690/)
  assert.match(pdf, /VIA06/)
  assert.match(pdf, /P684_P687/)
  assert.match(pdf, /2026-11-16/)
  assert.doesNotMatch(pdf, /Coordinate System/)
  assert.doesNotMatch(pdf, /Approved Elevation/)
  assert.doesNotMatch(pdf, /global reference/)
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
  assert.match(localPdf, /Local Control Points Coordinate/)
  assert.doesNotMatch(localPdf, /Coordinate System/)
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

test("setting out PDF keeps every segment label when the BCM has many nodes", () => {
  const nodes = Array.from({ length: 40 }, (_, index) => {
    const label = `N${String(index).padStart(2, "0")}`
    const point = { x: 500000 + index, y: 1500000 + index, z: 30 + index / 1000 }
    return { label, center: point, east: { ...point, x: point.x + 1 }, west: { ...point, x: point.x - 1 } }
  })
  const pdf = Buffer.from(settingOutPdf({
    projectName: "VI06",
    packageName: "BC08-6",
    bcmLabel: "P1241 to P1245",
    mode: "Global",
    adjustmentMm: 0,
    generatedOn: "2026-12-16",
    piers: [
      { name: "P1241", x: 517060.8206, y: 1570727.2631, z: 30.617 },
      { name: "P1243", x: 517050.2897, y: 1570668.1946, z: 30.9177 },
      { name: "P1244", x: 517038.2836, y: 1570568.9511, z: 31.4189 },
      { name: "P1245", x: 517032.2287, y: 1570509.2574, z: 31.7196 },
    ],
    nodes,
  })).toString("latin1")
  for (const node of nodes) assert.match(pdf, new RegExp(node.label))
  assert.match(pdf, /517060\.8206/)
  assert.match(pdf, /CONFIRM BY/)
  assert.match(pdf, /SURVEY/)
  assert.match(pdf, /CHECK/)
  assert.doesNotMatch(pdf, /Coordinate System/)
  const pages = pdf.match(/\/Type \/Page(?!s)/g)?.length ?? 0
  assert.ok(pages >= 2, `expected the long node list to continue on another page, got ${pages}`)
})

test("approved camber is added to setting-out Z and leaves X, Y, and pier elevations unchanged", async () => {
  const { geom, laid, ids } = straightFrame()
  const references = { first: [ids[0]], assign: { [ids[1]]: ids[0], [ids[2]]: ids[0], [ids[3]]: ids[0] } }
  const joints = laid.joints.map((joint, index) => (index === 0 ? { ...joint, z: 24.1782 } : joint))
  const labels = laid.nodes.map((node) => node.label)
  const pierZ = laid.piers.map((pier) => pier.z)
  const input = withMethodLocalX({ labels, joints, ids, references, geom, adjustmentMm: 50 }, laid)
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
  const input = withMethodLocalX({ labels, joints: laid.joints, ids, references, geom, adjustmentMm: 50 }, laid)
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
  const usingApproved = buildSettingOutTable(
    withMethodLocalX(
      { labels, joints, ids, references, geom, adjustmentMm: 50, approvedCambers: approvedCamberByNode(approved, ids) },
      laid,
    ),
  )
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
  const p684 = buildSettingOutTable(
    withMethodLocalX({ labels, joints, ids, references, geom, adjustmentMm: 50, approvedCambers: savedP684 }, laid),
  )
  const p685 = buildSettingOutTable(
    withMethodLocalX({ labels, joints, ids, references, geom, adjustmentMm: 50, approvedCambers: savedP685 }, laid),
  )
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
  const northTable = buildSettingOutTable(
    withMethodLocalX(
      { labels, joints, ids, references, geom, adjustmentMm: 0, approvedCambers: approvedCamberByNode(loadedNorth?.controlLine.byGroup["P684::P687"], ids) },
      laid,
    ),
  )
  const southTable = buildSettingOutTable(
    withMethodLocalX(
      { labels, joints, ids, references, geom, adjustmentMm: 0, approvedCambers: approvedCamberByNode(loadedSouth?.controlLine.byGroup["P684::P687"], ids) },
      laid,
    ),
  )
  assert.ok(Math.abs((northTable.nodes[0].global.center.z || 0) - (24.1782 + 4 / 1000)) < 1e-12)
  assert.ok(Math.abs((southTable.nodes[0].global.center.z || 0) - (24.1782 + 9 / 1000)) < 1e-12)
})

test("local X matches Method B X (m) for pier segment labels in both casting directions", () => {
  const geom = buildAlignment([ip(0, 0), ip(200, 0)])
  const profile = buildProfile([{ station: 0, level: 25, lvc: 0 }, { station: 200, level: 25, lvc: 0 }])
  const forward = layoutMethodB({
    piers: [
      { name: "P2", station: 50 },
      { name: "P3", station: 170 },
    ],
    gap: 0.05,
    segments: [
      { label: "P2-S00", length: 5 },
      { label: "P2-M00", length: 10 },
      { label: "P3-S00", length: 105 },
    ],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P3_End",
  })
  assert.equal(forward.direction, 1)
  const fIds = forward.joints.map((_, index) => nodeStorageId("P2::P3", index, forward.joints.length))
  const fRefs = { first: [fIds[1]], assign: { [fIds[0]]: fIds[1], [fIds[2]]: fIds[1] } }
  const fTable = buildSettingOutTable(
    withMethodLocalX(
      {
        labels: forward.nodes.map((node) => node.label),
        joints: forward.joints,
        ids: fIds,
        references: fRefs,
        geom,
        adjustmentMm: 0,
      },
      forward,
    ),
  )
  ;["P2-S00", "P2-M00", "P3-S00"].forEach((label) => {
    const index = forward.nodes.findIndex((node) => node.label === label)
    assert.ok(index >= 0)
    assert.equal(fTable.nodes[index].local?.center.x, forward.localX[index])
    assert.equal(fTable.nodes[index].local?.east.x, forward.localX[index])
    assert.equal(fTable.nodes[index].local?.west.x, forward.localX[index])
  })

  const backward = layoutMethodB({
    piers: [
      { name: "P3", station: 170 },
      { name: "P2", station: 50 },
    ],
    gap: 0.05,
    segments: [
      { label: "P3-S00", length: 105 },
      { label: "P2-M00", length: 10 },
      { label: "P2-S00", length: 5 },
    ],
    offset: 2.5,
    geom,
    profile,
    finalLabel: "P2_End",
  })
  assert.equal(backward.direction, -1)
  const bIds = backward.joints.map((_, index) => nodeStorageId("P3::P2", index, backward.joints.length))
  const bRefs = { first: [bIds[1]], assign: { [bIds[0]]: bIds[1], [bIds[2]]: bIds[1] } }
  const bTable = buildSettingOutTable(
    withMethodLocalX(
      {
        labels: backward.nodes.map((node) => node.label),
        joints: backward.joints,
        ids: bIds,
        references: bRefs,
        geom,
        adjustmentMm: 0,
      },
      backward,
    ),
  )
  backward.localX.forEach((value, index) => {
    assert.equal(bTable.nodes[index].local?.center.x, value)
    assert.notEqual(bTable.nodes[index].local?.center.x, backward.joints[index].station)
  })
})

test("a missing Method B X (m) stays blank instead of zero", () => {
  const { geom, laid, ids, references } = straightFrame()
  const table = buildSettingOutTable({
    labels: laid.nodes.map((node) => node.label),
    joints: laid.joints,
    ids,
    references,
    geom,
    adjustmentMm: 0,
    methodLocalX: [laid.localX[0], null, laid.localX[2], laid.localX[3]],
  })
  assert.equal(table.nodes[1].local?.center.x, null)
  assert.equal(table.nodes[1].local?.east.x, null)
  assert.equal(table.nodes[1].local?.center.y, 0)
  assert.equal(table.localXBlocked, true)
  assert.match(settingOutExportBlock(false, "local", table), /Method B X/)
})
