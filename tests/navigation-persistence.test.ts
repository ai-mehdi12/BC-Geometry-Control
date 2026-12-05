import assert from "node:assert/strict"
import test from "node:test"
import {
  DEFAULT_NAVIGATION,
  NAVIGATION_STORAGE_KEY,
  normalizeNavigationState,
  clearNavigationState,
  readNavigationState,
  writeNavigationState,
} from "../src/lib/navigation-persistence"

function mockStorage() {
  const data = new Map<string, string>()
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null
    },
    setItem(key: string, value: string) {
      data.set(key, value)
    },
    removeItem(key: string) {
      data.delete(key)
    },
    clear() {
      data.clear()
    },
    get length() {
      return data.size
    },
    key() {
      return null
    },
  } as Storage
}

test("missing storage opens the BC Geometry Control homepage", () => {
  ;(globalThis as { localStorage?: Storage }).localStorage = mockStorage()
  assert.equal(readNavigationState(), null)
  assert.deepEqual(normalizeNavigationState(null), null)
})

test("navigation round-trips main menu and subtabs", () => {
  ;(globalThis as { localStorage?: Storage }).localStorage = mockStorage()
  writeNavigationState({
    mainMenu: "casting",
    preparationTab: "segment",
    castingTab: "form-traveller",
  })
  const raw = localStorage.getItem(NAVIGATION_STORAGE_KEY)
  assert.ok(raw)
  assert.deepEqual(readNavigationState(), {
    mainMenu: "casting",
    preparationTab: "segment",
    castingTab: "form-traveller",
  })
})

test("invalid main menu falls back to the homepage", () => {
  assert.deepEqual(normalizeNavigationState({ mainMenu: "unknown" }), null)
  assert.deepEqual(normalizeNavigationState({ mainMenu: "data-manager", preparationTab: "control", castingTab: "erection" }), DEFAULT_NAVIGATION)
})

test("clearNavigationState removes persisted tabs", () => {
  ;(globalThis as { localStorage?: Storage }).localStorage = mockStorage()
  writeNavigationState({ mainMenu: "casting", preparationTab: "segment", castingTab: "erection" })
  clearNavigationState()
  assert.equal(readNavigationState(), null)
})

test("invalid subtabs recover safe defaults", () => {
  assert.deepEqual(
    normalizeNavigationState({ mainMenu: "preparation", preparationTab: "bad", castingTab: "bad" }),
    { mainMenu: "preparation", preparationTab: "alignment", castingTab: "setting-out" },
  )
})