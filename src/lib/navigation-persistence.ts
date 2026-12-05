export const NAVIGATION_STORAGE_KEY = "bc-geometry-navigation-v1"

export type MainMenuId = "geometry" | "preparation" | "data-manager" | "casting" | "cast-survey"

export type PreparationTabId = "information" | "alignment" | "span" | "segment" | "deflection" | "control"

export type CastingTabId = "setting-out" | "erection" | "form-traveller"

export type NavigationState = {
  mainMenu: MainMenuId
  preparationTab: PreparationTabId
  castingTab: CastingTabId
}

const MAIN_MENUS = new Set<MainMenuId>(["geometry", "preparation", "data-manager", "casting", "cast-survey"])
const PREPARATION_TABS = new Set<PreparationTabId>(["information", "alignment", "span", "segment", "deflection", "control"])
const CASTING_TABS = new Set<CastingTabId>(["setting-out", "erection", "form-traveller"])

export const DEFAULT_NAVIGATION: NavigationState = {
  mainMenu: "geometry",
  preparationTab: "alignment",
  castingTab: "setting-out",
}

function readStorage(): string | null {
  if (typeof localStorage === "undefined") return null
  try {
    return localStorage.getItem(NAVIGATION_STORAGE_KEY)
  } catch {
    return null
  }
}

function writeStorage(payload: string) {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(NAVIGATION_STORAGE_KEY, payload)
  } catch {
    /* ignore quota or privacy mode */
  }
}

/** Validates stored navigation and falls back to the BC Geometry Control homepage when invalid. */
export function normalizeNavigationState(raw: unknown): NavigationState | null {
  if (!raw || typeof raw !== "object") return null
  const source = raw as Record<string, unknown>
  let mainMenu = String(source.mainMenu || "") as MainMenuId
  if (!MAIN_MENUS.has(mainMenu)) return null
  if (mainMenu === "data-manager") {
    return { ...DEFAULT_NAVIGATION }
  }
  let preparationTab = String(source.preparationTab || DEFAULT_NAVIGATION.preparationTab) as PreparationTabId
  if (!PREPARATION_TABS.has(preparationTab)) preparationTab = DEFAULT_NAVIGATION.preparationTab
  let castingTab = String(source.castingTab || DEFAULT_NAVIGATION.castingTab) as CastingTabId
  if (!CASTING_TABS.has(castingTab)) castingTab = DEFAULT_NAVIGATION.castingTab
  if (mainMenu === "geometry" || mainMenu === "cast-survey") {
    return { mainMenu, preparationTab, castingTab }
  }
  if (mainMenu === "preparation") {
    return { mainMenu, preparationTab, castingTab }
  }
  return { mainMenu, preparationTab, castingTab }
}

export function readNavigationState(): NavigationState | null {
  const text = readStorage()
  if (!text) return null
  try {
    return normalizeNavigationState(JSON.parse(text))
  } catch {
    return null
  }
}

export function writeNavigationState(state: NavigationState) {
  const normalized = normalizeNavigationState(state)
  if (!normalized) {
    writeStorage(JSON.stringify(DEFAULT_NAVIGATION))
    return
  }
  writeStorage(JSON.stringify(normalized))
}

export function clearNavigationState() {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.removeItem(NAVIGATION_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}