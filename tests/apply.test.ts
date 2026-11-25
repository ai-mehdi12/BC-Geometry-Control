import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { readSharedStore, writeSharedRecord } from "../src/lib/storage/shared-file"
import {
  type AppState,
  alignmentChanged,
  applyAlignment,
  applySaved,
  applySpan,
  freshState,
  absorbApproved,
  applyInfo,
  applyProject,
  applySegment,
  infoChanged,
  loadStored,
  persist,
  projectStorageKey,
  segmentChanged,
  spanChanged,
} from "../src/lib/model"

function memoryStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => store.clear(),
    key: () => null,
    get length() {
      return store.size
    },
  }
}

function appliedBase() {
  const aligned = applyAlignment(freshState())
  assert.equal(aligned.ok, true)
  const spanned = applySpan(aligned.state)
  assert.equal(spanned.ok, true)
  return spanned.state
}

test("alignment Apply saves the plan and an invalid edit does not replace it", () => {
  const storage = memoryStorage()
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })
  const saved = appliedBase()
  persist(saved)
  const firstX = saved.applied?.horizontal[0].x
  const edited: AppState = {
    ...saved,
    horizontal: saved.horizontal.map((point, index) => (index === 0 ? { ...point, x: point.x + 25 } : point)),
  }
  assert.equal(alignmentChanged(edited, saved), true)
  assert.equal(JSON.parse(localStorage.getItem(projectStorageKey(saved.info.projectName)) || "{}").horizontal[0].x, firstX)

  const again = applyAlignment(edited)
  assert.equal(again.ok, true)
  assert.equal(again.state.applied?.horizontal[0].x, firstX + 25)
  persist(again.state)
  const reloaded = loadStored()
  assert.equal(reloaded?.applied?.horizontal[0].x, firstX + 25)
  assert.equal(alignmentChanged(again.state, reloaded as AppState), false)

  const broken = { ...again.state, horizontal: again.state.horizontal.slice(0, 1) }
  const rejected = applyAlignment(broken, again.state)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.state.horizontal.length, again.state.horizontal.length)
  assert.equal(rejected.state.applied?.horizontal[0].x, firstX + 25)
  const still = loadStored()
  assert.equal(still?.applied?.horizontal[0].x, firstX + 25)
})

test("span Apply updates chainage, and a reload restores the last apply", () => {
  const storage = memoryStorage()
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })
  const saved = appliedBase()
  persist(saved)
  const edited: AppState = {
    ...saved,
    span: {
      ...saved.span,
      piers: saved.span.piers.map((pier, index) => (index === 0 ? { ...pier, span: 55 } : pier)),
    },
  }
  assert.equal(spanChanged(edited, saved), true)
  const applied = applySpan(edited)
  assert.equal(applied.ok, true)
  assert.equal(applied.state.span.piers[1].km, saved.span.ip1 + 55)
  persist(applied.state)
  const named = {
    ...applied.state,
    span: {
      ...applied.state.span,
      piers: applied.state.span.piers.map((pier, index) => (index === 0 ? { ...pier, name: "" } : pier)),
    },
  }
  const rejected = applySpan(named, applied.state)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.state.span.piers[0].name, applied.state.span.piers[0].name)
  const stored = JSON.parse(localStorage.getItem(projectStorageKey(saved.info.projectName)) || "{}")
  assert.equal(stored.span.piers[0].name, applied.state.span.piers[0].name)
  assert.equal(stored.span.piers[0].span, 55)

  const absorbed = absorbApproved(named, applied.state, applied.state)
  assert.equal(absorbed.held.includes("span"), true)
  assert.equal(absorbed.draft.span.piers[0].name, "")
  const restored = absorbApproved(applied.state, applied.state, applied.state)
  assert.deepEqual(restored.held, [])
  assert.equal(spanChanged(restored.draft, applied.state), false)
  const back = loadStored()
  assert.equal(back?.span.piers[0].span, 55)
  assert.equal(back?.span.piers[1].km, saved.span.ip1 + 55)
})

test("information and segment Apply stay project-specific and reject invalid input", () => {
  const storage = memoryStorage()
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })
  const saved = { ...appliedBase(), info: { ...appliedBase().info, projectName: "VIA06", packageName: "P1170_P1218" } }
  persist(saved)
  const renamed = { ...saved, info: { ...saved.info, projectName: "Other" } }
  assert.equal(infoChanged(renamed, saved), true)
  const accepted = applyInfo(renamed, saved)
  assert.equal(accepted.ok, true)
  persist(accepted.state)
  assert.equal(loadStored()?.info.projectName, "Other")
  assert.ok(localStorage.getItem(projectStorageKey("VIA06")))
  const clash = applyInfo({ ...accepted.state, info: { ...accepted.state.info, projectName: "VIA06" } }, accepted.state)
  assert.equal(clash.ok, false)
  assert.equal(loadStored()?.info.projectName, "Other")

  const blank = applyInfo({ ...accepted.state, info: { ...accepted.state.info, projectName: "  " } }, accepted.state)
  assert.equal(blank.ok, false)
  const lengths = { ...accepted.state, segment: { ...accepted.state.segment, byGroup: { "0": { edited: true, selected: 0, segments: [{ label: "", length: -1 }] } } } }
  const badSegments = applySegment(lengths, accepted.state)
  assert.equal(badSegments.ok, false)
  assert.equal(segmentChanged(lengths, accepted.state), true)
  const good = applySegment({ ...accepted.state, segment: { ...accepted.state.segment, gapStart: 1.5, byGroup: { "0": { edited: true, selected: 0, segments: [{ label: "S01", length: 12 }] } } } }, accepted.state)
  assert.equal(good.ok, true)
  persist(good.state)
  assert.equal(loadStored()?.segment.gapStart, 1.5)
  assert.equal(loadStored()?.segment.byGroup["P1::P2"].segments[0].label, "S01")
})

test("one Apply saves information, alignment, span, and segment together", () => {
  const storage = memoryStorage()
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })
  const saved = { ...appliedBase(), info: { ...appliedBase().info, projectName: "VIA06", description: "BCM" } }
  const draft = {
    ...saved,
    info: { ...saved.info, description: "BCM shared" },
    segment: { ...saved.segment, gapStart: 0.033, gapEnd: 0 },
  }
  const rejected = applyProject({ ...draft, info: { ...draft.info, projectName: "  " } }, saved)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.state.info.description, "BCM")
  const accepted = applyProject(draft, saved)
  assert.equal(accepted.ok, true)
  assert.equal(accepted.state.info.description, "BCM shared")
  assert.equal(accepted.state.segment.gapStart, 0.033)
  assert.equal(accepted.state.span.piers[0].name, saved.span.piers[0].name)
  assert.equal(accepted.state.horizontal[0].x, saved.horizontal[0].x)
})

test("the shared project file keeps each project name and is what a new browser loads", () => {
  const file = path.join(os.tmpdir(), `bc-shared-${Date.now()}.json`)
  const first = writeSharedRecord({ info: { projectName: "VIA06" }, segment: { gapStart: 0 } }, file)
  assert.equal(first.ok, true)
  const updated = writeSharedRecord({ info: { projectName: "VIA06" }, segment: { gapStart: 0.033 } }, file)
  assert.equal(updated.ok, true)
  const clash = writeSharedRecord({ info: { projectName: "Other" }, segment: { gapStart: 1 } }, file)
  assert.equal(clash.ok, true)
  const blocked = writeSharedRecord({ info: { projectName: "VIA06" }, segment: { gapStart: 9 } }, file)
  assert.equal(blocked.ok, false)
  const store = readSharedStore(file)
  assert.equal(store.active, "Other")
  assert.equal((store.projects.VIA06 as { segment: { gapStart: number } }).segment.gapStart, 0.033)
  fs.unlinkSync(file)
})
