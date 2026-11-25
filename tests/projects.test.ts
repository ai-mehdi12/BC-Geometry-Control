import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { applySaved, freshState, projectHasUnsavedEdits } from "../src/lib/model"
import {
  blankProjectRecord,
  createEmptyProject,
  createProjectId,
  engineeringSnapshot,
  migrateSharedStore,
  readProjectRecord,
  readSharedStore,
  saveProjectById,
  sharedProjectPath,
} from "../src/lib/storage/shared-file"

function tempFile() {
  return path.join(os.tmpdir(), `bc-projects-${Date.now()}-${Math.random().toString(36).slice(2)}.json`)
}

function viaRecord(marker: number) {
  return {
    info: { projectName: "VIA06", packageName: "P1170_P1218" },
    horizontal: [
      { x: marker, y: 1, r: 0, cx: 0, cy: 0 },
      { x: marker + 10, y: 1, r: 0, cx: 0, cy: 0 },
    ],
    vertical: [
      { station: 0, level: 30, lvc: 0 },
      { station: 20, level: 31, lvc: 0 },
    ],
    span: { piers: [{ name: "P1170", span: 40, km: 100 }] },
    segment: {
      gapStart: 0,
      gapEnd: 0,
      group: 0,
      byGroup: { "P1170::P1173": { edited: true, selected: 0, segments: [{ label: "S01", length: 2.5 }], endGap: 0.05, finalLabel: "END-P1173" } },
    },
    constructionDeflection: {
      group: 0,
      byGroup: { "0": { nodes: [{ id: "P1170::P1173#0", label: "S01", nodeNumber: 12 }], stages: [{ name: "Stage 1", deflections: [1.5] }] } },
    },
    controlLine: { group: 0, byGroup: { "P1170::P1173": { nodes: [{ id: "P1170::P1173#0", camber: 4 }] } } },
    applied: {
      horizontal: [
        { x: marker, y: 1, r: 0, cx: 0, cy: 0 },
        { x: marker + 10, y: 1, r: 0, cx: 0, cy: 0 },
      ],
      vertical: [
        { station: 0, level: 30, lvc: 0 },
        { station: 20, level: 31, lvc: 0 },
      ],
    },
  }
}

test("A and I migration keeps the VIA06 engineering record", () => {
  assert.equal(fs.existsSync(sharedProjectPath), true)
  const raw = JSON.parse(fs.readFileSync(sharedProjectPath, "utf8"))
  const source = raw.legacyByName?.VIA06 || raw.projects?.VIA06
  assert.equal(source?.info?.projectName, "VIA06")
  assert.equal(source?.info?.packageName, "P1170_P1218")
  const migrated = migrateSharedStore(raw, "2026-11-10T00:00:00.000Z", ["prj_via06"])
  const live = migrated.projects.prj_via06 || Object.values(migrated.projects).find((item) => (item as { info?: { projectName?: string } }).info?.projectName === "VIA06")
  assert.ok(live)
  assert.deepEqual(engineeringSnapshot(live), engineeringSnapshot(source))
  if (migrated.legacyByName?.VIA06) assert.deepEqual(engineeringSnapshot(migrated.legacyByName.VIA06), engineeringSnapshot(source))
  assert.equal((live as { horizontal: { x: number }[] }).horizontal.length, source.horizontal.length)
  assert.equal((live as { span: { piers: unknown[] } }).span.piers.length, source.span.piers.length)
})

test("B H a new project gets its own id and leaves VIA06 unchanged", () => {
  const file = tempFile()
  const raw = { active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: viaRecord(516674) } }
  const migrated = migrateSharedStore(raw, raw.savedAt, ["prj_via06"])
  fs.writeFileSync(file, JSON.stringify(migrated))
  const before = engineeringSnapshot(readSharedStore(file).projects.prj_via06)
  const created = createEmptyProject("VIA07", "P1219_P1250", file, "prj_via07", "2026-11-10T01:00:00.000Z")
  assert.equal(created.ok, true)
  if (!created.ok) return
  assert.equal(created.id, "prj_via07")
  assert.notEqual(created.id, "prj_via06")
  assert.deepEqual(engineeringSnapshot(readSharedStore(file).projects.prj_via06), before)
  assert.equal(created.record.span.piers.length, 0)
  assert.deepEqual(created.record.segment.byGroup, {})
  assert.deepEqual(created.record.controlLine.byGroup, {})
  assert.notEqual(created.record.horizontal[0].x, 516674)
  fs.unlinkSync(file)
})

test("C J opening one project does not expose the other project's geometry", () => {
  const file = tempFile()
  const raw = { active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: viaRecord(516674) } }
  fs.writeFileSync(file, JSON.stringify(migrateSharedStore(raw, raw.savedAt, ["prj_via06"])))
  createEmptyProject("VIA07", "P1219_P1250", file, "prj_via07", "2026-11-10T01:00:00.000Z")
  const via06 = applySaved(readProjectRecord("prj_via06", file)?.record, freshState())
  const via07 = applySaved(readProjectRecord("prj_via07", file)?.record, freshState())
  assert.ok(via06 && via07)
  if (!via06 || !via07) return
  assert.equal(via06.info.projectName, "VIA06")
  assert.equal(via07.info.projectName, "VIA07")
  assert.equal(via06.span.piers[0].name, "P1170")
  assert.equal(via07.span.piers.length, 0)
  assert.equal(via07.segment.byGroup["P1170::P1173"], undefined)
  assert.equal(via07.constructionDeflection.byGroup["0"], undefined)
  assert.equal(via07.controlLine.byGroup["P1170::P1173"], undefined)
  assert.notEqual(via07.horizontal[0].x, via06.horizontal[0].x)
  fs.unlinkSync(file)
})

test("D G the same BCM name stays independent in each project", () => {
  const file = tempFile()
  const first = viaRecord(10)
  const second = viaRecord(80)
  second.info = { projectName: "BC01", packageName: "P100_P150" }
  second.segment.byGroup["P1170::P1173"].endGap = 0.2
  second.segment.byGroup["P1170::P1173"].segments[0].length = 9
  second.controlLine.byGroup["P1170::P1173"].nodes[0].camber = 11
  second.constructionDeflection.byGroup["0"].stages[0].name = "Prestressing"
  second.constructionDeflection.byGroup["0"].stages[0].deflections = [-3]
  const raw = { active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: first, BC01: second } }
  fs.writeFileSync(file, JSON.stringify(migrateSharedStore(raw, raw.savedAt, ["prj_via06", "prj_bc01"])))
  const via = applySaved(readProjectRecord("prj_via06", file)?.record, freshState())
  const other = applySaved(readProjectRecord("prj_bc01", file)?.record, freshState())
  assert.ok(via && other)
  if (!via || !other) return
  assert.equal(via.segment.byGroup["P1170::P1173"].endGap, 0.05)
  assert.equal(other.segment.byGroup["P1170::P1173"].endGap, 0.2)
  assert.equal(via.segment.byGroup["P1170::P1173"].segments[0].length, 2.5)
  assert.equal(other.segment.byGroup["P1170::P1173"].segments[0].length, 9)
  assert.equal(via.controlLine.byGroup["P1170::P1173"].nodes[0].camber, 4)
  assert.equal(other.controlLine.byGroup["P1170::P1173"].nodes[0].camber, 11)
  assert.equal(via.constructionDeflection.byGroup["0"].stages[0].name, "Stage 1")
  assert.equal(other.constructionDeflection.byGroup["0"].stages[0].name, "Prestressing")
  assert.equal(other.constructionDeflection.byGroup["0"].stages[0].deflections[0], -3)
  fs.unlinkSync(file)
})

test("E both projects remain after the store is read again", () => {
  const file = tempFile()
  fs.writeFileSync(file, JSON.stringify(migrateSharedStore({ active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: viaRecord(10) } }, "2026-11-10T00:00:00.000Z", ["prj_via06"])))
  createEmptyProject("VIA07", "P1219_P1250", file, "prj_via07", "2026-11-10T01:00:00.000Z")
  const again = readSharedStore(file)
  assert.deepEqual(again.registry.map((item) => item.name).sort(), ["VIA06", "VIA07"])
  assert.equal(again.projects.prj_via06 && again.projects.prj_via07 ? true : false, true)
  fs.unlinkSync(file)
})

test("F an unapplied edit is not written into either project", () => {
  const file = tempFile()
  fs.writeFileSync(file, JSON.stringify(migrateSharedStore({ active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: viaRecord(10) } }, "2026-11-10T00:00:00.000Z", ["prj_via06"])))
  const saved = applySaved(readProjectRecord("prj_via06", file)?.record, freshState())
  assert.ok(saved)
  if (!saved) return
  const draft = { ...saved, info: { ...saved.info, description: "not applied" } }
  assert.equal(projectHasUnsavedEdits(draft, saved), true)
  createEmptyProject("VIA07", "P1219_P1250", file, "prj_via07", "2026-11-10T01:00:00.000Z")
  const reloaded = applySaved(readProjectRecord("prj_via06", file)?.record, freshState())
  const other = applySaved(readProjectRecord("prj_via07", file)?.record, freshState())
  assert.equal(reloaded?.info.description || "", "")
  assert.equal(other?.info.description || "", "")
  assert.equal(projectHasUnsavedEdits(saved, reloaded || saved), false)
  fs.unlinkSync(file)
})

test("project ids are unique and a blank project has no saved geometry", () => {
  assert.notEqual(createProjectId(1, "aaaa"), createProjectId(2, "bbbb"))
  const blank = applySaved(blankProjectRecord("prj_blank", "Empty", "P0"), freshState())
  assert.ok(blank)
  if (!blank) return
  assert.equal(blank.projectId, "prj_blank")
  assert.equal(blank.span.piers.length, 0)
  assert.deepEqual(blank.segment.byGroup, {})
  assert.deepEqual(blank.constructionDeflection.byGroup, {})
  assert.deepEqual(blank.controlLine.byGroup, {})
  assert.equal(blank.applied, null)
  assert.equal(blank.horizontal[0].x, 0)
})

test("a project and package pair is unique while either field may repeat", () => {
  const file = tempFile()
  fs.writeFileSync(file, JSON.stringify(migrateSharedStore({ active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: viaRecord(516674) } }, "2026-11-10T00:00:00.000Z", ["prj_via06"])))
  const before = engineeringSnapshot(readSharedStore(file).projects.prj_via06)
  const sameProject = createEmptyProject("VIA06", "P1219_P1250", file, "prj_via06_b", "2026-11-10T01:00:00.000Z")
  const samePackage = createEmptyProject("VIA07", "P1170_P1218", file, "prj_via07", "2026-11-10T01:00:00.000Z")
  const bothNew = createEmptyProject("BC01", "P100_P150", file, "prj_bc01", "2026-11-10T01:00:00.000Z")
  const duplicate = createEmptyProject("  via06 ", " p1170_p1218 ", file, "prj_copy", "2026-11-10T01:00:00.000Z")
  assert.equal(sameProject.ok, true)
  assert.equal(samePackage.ok, true)
  assert.equal(bothNew.ok, true)
  assert.equal(duplicate.ok, false)
  if (duplicate.ok) return
  assert.equal(duplicate.message, "This project and package combination already exists.")
  const store = readSharedStore(file)
  assert.equal(store.projects.prj_copy, undefined)
  assert.deepEqual(engineeringSnapshot(store.projects.prj_via06), before)
  const opened = ["prj_via06", "prj_via06_b", "prj_via07", "prj_bc01"].map((id) => readProjectRecord(id, file)?.record)
  assert.deepEqual(
    opened.map((record) => [record?.info?.projectName, record?.info?.packageName]),
    [
      ["VIA06", "P1170_P1218"],
      ["VIA06", "P1219_P1250"],
      ["VIA07", "P1170_P1218"],
      ["BC01", "P100_P150"],
    ],
  )
  assert.equal(applySaved(opened[1], freshState())?.span.piers.length, 0)
  assert.equal(applySaved(opened[0], freshState())?.span.piers[0].name, "P1170")
  const renamed = saveProjectById({ ...blankProjectRecord("prj_via06_b", "VIA06", "P1170_P1218"), projectId: "prj_via06_b" }, file)
  assert.equal(renamed.ok, false)
  assert.deepEqual(engineeringSnapshot(readSharedStore(file).projects.prj_via06), before)
  fs.unlinkSync(file)
})

test("saving one project id does not replace the other record", () => {
  const file = tempFile()
  fs.writeFileSync(file, JSON.stringify(migrateSharedStore({ active: "VIA06", savedAt: "2026-11-10T00:00:00.000Z", projects: { VIA06: viaRecord(10) } }, "2026-11-10T00:00:00.000Z", ["prj_via06"])))
  createEmptyProject("VIA07", "P1219_P1250", file, "prj_via07", "2026-11-10T01:00:00.000Z")
  const before = engineeringSnapshot(readSharedStore(file).projects.prj_via06)
  const saved = saveProjectById(blankProjectRecord("prj_via07", "VIA07", "P1219_P1250"), file, "2026-11-10T02:00:00.000Z")
  assert.equal(saved.ok, true)
  assert.deepEqual(engineeringSnapshot(readSharedStore(file).projects.prj_via06), before)
  fs.unlinkSync(file)
})
