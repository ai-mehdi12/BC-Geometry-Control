import fs from "node:fs"
import path from "node:path"

export const sharedProjectPath = path.join(process.cwd(), "data", "shared-project.json")

export type ProjectMetadata = {
  id: string
  name: string
  packageName: string
  createdAt: string
  updatedAt: string
}

export type SharedStore = {
  active: string
  activeId: string
  savedAt: string
  projects: Record<string, unknown>
  registry: ProjectMetadata[]
  /** Untouched name-keyed copy from before ids were introduced. */
  legacyByName?: Record<string, unknown>
}

type SavedRecord = {
  projectId?: string
  info?: { projectName?: string; packageName?: string }
  [key: string]: unknown
}

export function createProjectId(now = Date.now(), salt = Math.random().toString(36).slice(2, 10)) {
  return `prj_${now.toString(36)}_${salt}`
}

export function readSharedStore(file = sharedProjectPath): SharedStore {
  try {
    const parsed = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf8"))
    return {
      active: typeof parsed.active === "string" ? parsed.active : "",
      activeId: typeof parsed.activeId === "string" ? parsed.activeId : "",
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
      projects: parsed.projects && typeof parsed.projects === "object" ? parsed.projects : {},
      registry: Array.isArray(parsed.registry) ? parsed.registry.filter(isMetadata) : [],
      legacyByName: parsed.legacyByName && typeof parsed.legacyByName === "object" ? parsed.legacyByName : undefined,
    }
  } catch {
    return { active: "", activeId: "", savedAt: "", projects: {}, registry: [] }
  }
}

export function storeUsesIds(store: SharedStore) {
  return store.registry.length > 0 && Boolean(store.activeId)
}

/** Copy a name-keyed store onto stable ids. The original name map is kept as legacyByName. */
export function migrateSharedStore(raw: unknown, now = new Date().toISOString(), ids: string[] = []): SharedStore {
  const parsed = raw && typeof raw === "object" ? (raw as SharedStore & { projects?: Record<string, SavedRecord> }) : null
  if (parsed && Array.isArray(parsed.registry) && parsed.registry.length > 0 && parsed.activeId) {
    return readStoreFromObject(parsed)
  }
  const named = parsed?.projects && typeof parsed.projects === "object" ? parsed.projects : {}
  const legacyByName = structuredClone(named) as Record<string, unknown>
  const registry: ProjectMetadata[] = []
  const projects: Record<string, unknown> = {}
  Object.keys(named).forEach((name, index) => {
    const record = named[name]
    const info = record?.info || {}
    const id = ids[index] || (typeof record?.projectId === "string" && record.projectId) || createProjectId()
    const stamp = typeof parsed?.savedAt === "string" && parsed.savedAt ? parsed.savedAt : now
    registry.push({
      id,
      name: String(info.projectName || name).trim() || name,
      packageName: String(info.packageName || ""),
      createdAt: stamp,
      updatedAt: stamp,
    })
    projects[id] = { ...record, projectId: id }
  })
  const activeName = typeof parsed?.active === "string" ? parsed.active : ""
  const active = registry.find((item) => item.name === activeName) || registry[0]
  return {
    active: active?.name || "",
    activeId: active?.id || "",
    savedAt: typeof parsed?.savedAt === "string" ? parsed.savedAt : now,
    registry,
    projects,
    legacyByName,
  }
}

export function blankProjectRecord(id: string, name: string, packageName: string) {
  return {
    projectId: id,
    info: {
      projectName: name,
      packageName,
      description: "",
      girderDepth: 2,
      controlPointOffset: 1.8,
      formSupport: 0,
      epoxy: 0.001,
    },
    horizontal: [
      { x: 0, y: 0, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
      { x: 1, y: 0, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
    ],
    vertical: [
      { station: 0, level: 0, lvc: 0 },
      { station: 1, level: 0, lvc: 0 },
    ],
    showCircles: true,
    span: { offset: 0, dist: 0, ip1: 0, input: "span", piers: [] as Array<{ name: string; span: number; km: number }> },
    segment: { gapStart: 0, gapEnd: 0, group: 0, gapReview: "", byGroup: {} },
    constructionDeflection: { group: 0, byGroup: {} },
    controlLine: { group: 0, byGroup: {} },
    settingOut: { group: 0, byGroup: {} },
    applied: null,
  }
}

export function engineeringSnapshot(record: unknown) {
  if (!record || typeof record !== "object") return null
  const copy = { ...(record as Record<string, unknown>) }
  delete copy.projectId
  return copy
}

export function ensureProjectRegistry(file = sharedProjectPath, now = new Date().toISOString()) {
  let raw: unknown = null
  try {
    raw = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf8"))
  } catch {
    return { store: readSharedStore(file), backup: "" }
  }
  const current = readSharedStore(file)
  if (storeUsesIds(current)) return { store: current, backup: "" }
  const backup = backupSharedFile(file, now)
  const migrated = migrateSharedStore(raw, now)
  writeStore(migrated, file)
  return { store: migrated, backup }
}

export function listProjectMetadata(file = sharedProjectPath) {
  const store = readSharedStore(file)
  return store.registry.slice().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
}

export function readProjectRecord(id: string, file = sharedProjectPath) {
  const store = readSharedStore(file)
  const record = store.projects[id]
  if (!record) return null
  const meta = store.registry.find((item) => item.id === id)
  return { record: record as SavedRecord, savedAt: meta?.updatedAt || store.savedAt, meta }
}

export function projectIdentity(name: string, packageName: string) {
  return `${name.trim().toLowerCase()}\u0000${packageName.trim().toLowerCase()}`
}

const duplicateProjectMessage = "This project and package combination already exists."

function hasProjectIdentity(store: SharedStore, name: string, packageName: string, exceptId = "") {
  const key = projectIdentity(name, packageName)
  if (store.registry.length) {
    return store.registry.some((item) => item.id !== exceptId && projectIdentity(item.name, item.packageName) === key)
  }
  return Object.entries(store.projects).some(([projectKey, record]) => {
    if (projectKey === exceptId) return false
    const info = record && typeof record === "object" ? (record as { info?: { projectName?: string; packageName?: string } }).info : undefined
    return projectIdentity(String(info?.projectName || projectKey), String(info?.packageName || "")) === key
  })
}

export function createEmptyProject(
  name: string,
  packageName: string,
  file = sharedProjectPath,
  id = createProjectId(),
  now = new Date().toISOString(),
) {
  const trimmed = String(name || "").trim()
  const pkg = String(packageName || "").trim()
  if (!trimmed || !pkg) return { ok: false as const, message: "Enter a project name and a package name." }
  const store = readSharedStore(file)
  if (hasProjectIdentity(store, trimmed, pkg)) return { ok: false as const, message: duplicateProjectMessage }
  const record = blankProjectRecord(id, trimmed, pkg)
  store.registry.push({ id, name: trimmed, packageName: pkg, createdAt: now, updatedAt: now })
  store.projects[id] = record
  store.active = trimmed
  store.activeId = id
  store.savedAt = now
  writeStore(store, file)
  return { ok: true as const, id, savedAt: now, record }
}

export function saveProjectById(record: SavedRecord, file = sharedProjectPath, now = new Date().toISOString()) {
  const id = String(record.projectId || "").trim()
  const store = readSharedStore(file)
  const meta = store.registry.find((item) => item.id === id)
  if (!id || !meta || !store.projects[id]) return { ok: false as const, message: "That project is not in the registry." }
  const name = String(record.info?.projectName || meta.name).trim() || meta.name
  const pkg = String(record.info?.packageName || "").trim()
  if (hasProjectIdentity(store, name, pkg, id)) return { ok: false as const, message: duplicateProjectMessage }
  store.projects[id] = { ...record, projectId: id }
  meta.name = name
  meta.packageName = pkg
  meta.updatedAt = now
  store.active = name
  store.activeId = id
  store.savedAt = now
  writeStore(store, file)
  return { ok: true as const, savedAt: now, active: name, activeId: id }
}

export function writeSharedRecord(record: SavedRecord, file = sharedProjectPath) {
  const name = record.info?.projectName?.trim() || "untitled"
  const store = readSharedStore(file)
  if (storeUsesIds(store)) {
    if (record.projectId) return saveProjectById(record, file)
    const pkg = String(record.info?.packageName || "").trim()
    const match = store.registry.find((item) => projectIdentity(item.name, item.packageName) === projectIdentity(name, pkg))
    if (match && store.activeId && match.id !== store.activeId) {
      return { ok: false as const, message: duplicateProjectMessage }
    }
    if (match) return saveProjectById({ ...record, projectId: match.id }, file)
    if (store.activeId && store.projects[store.activeId]) return saveProjectById({ ...record, projectId: store.activeId }, file)
  }
  if (store.projects[name] && store.active && store.active !== name) {
    return { ok: false as const, message: `A saved project named ${name} already exists.` }
  }
  store.projects[name] = record
  store.active = name
  store.savedAt = new Date().toISOString()
  writeStore(store, file)
  return { ok: true as const, savedAt: store.savedAt, active: name }
}

export function activeProjectRecord(store: SharedStore) {
  if (store.activeId && store.projects[store.activeId]) {
    const meta = store.registry.find((item) => item.id === store.activeId)
    return { record: store.projects[store.activeId] as SavedRecord, savedAt: meta?.updatedAt || store.savedAt }
  }
  const named = store.active ? store.projects[store.active] : null
  if (!named) return null
  return { record: named as SavedRecord, savedAt: store.savedAt }
}

function backupSharedFile(file: string, now: string) {
  const stamp = now.replace(/[:.]/g, "-")
  const backup = path.join(path.dirname(file), "backups", `shared-project-${stamp}.json`)
  fs.mkdirSync(path.dirname(backup), { recursive: true })
  fs.copyFileSync(file, backup)
  return backup
}

/** Replace only the BCM visibility list. Engineering, survey, and casting fields stay as stored. */
export function updateProjectBcmVisibility(projectId: string, visibility: unknown, file = sharedProjectPath) {
  const id = String(projectId || "").trim()
  const store = readSharedStore(file)
  const current = store.projects[id]
  if (!id || !current || typeof current !== "object") return { ok: false as const, message: "That project is not in the registry." }
  store.projects[id] = { ...(current as Record<string, unknown>), bcmVisibility: visibility }
  writeStore(store, file)
  return { ok: true as const }
}

function writeStore(store: SharedStore, file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body: SharedStore = {
    active: store.active,
    activeId: store.activeId,
    savedAt: store.savedAt,
    projects: store.projects,
    registry: store.registry,
  }
  if (store.legacyByName) body.legacyByName = store.legacyByName
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(/* turbopackIgnore: true */ temporary, JSON.stringify(body))
  fs.renameSync(/* turbopackIgnore: true */ temporary, file)
}

function readStoreFromObject(parsed: SharedStore): SharedStore {
  return {
    active: typeof parsed.active === "string" ? parsed.active : "",
    activeId: typeof parsed.activeId === "string" ? parsed.activeId : "",
    savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
    projects: parsed.projects && typeof parsed.projects === "object" ? parsed.projects : {},
    registry: Array.isArray(parsed.registry) ? parsed.registry.filter(isMetadata) : [],
    legacyByName: parsed.legacyByName && typeof parsed.legacyByName === "object" ? parsed.legacyByName : undefined,
  }
}

function isMetadata(value: unknown): value is ProjectMetadata {
  if (!value || typeof value !== "object") return false
  const item = value as ProjectMetadata
  return typeof item.id === "string" && typeof item.name === "string"
}
