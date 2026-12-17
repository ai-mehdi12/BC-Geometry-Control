import { downstreamScopesFromRecord } from "../bc-bridge-approval"
import { normalizeBcmVisibility, type BcmVisibility } from "../bcm-visibility"
import {
  activeProjectRecord,
  createEmptyProject,
  createProjectId,
  ensureProjectRegistry,
  listProjectMetadata,
  readProjectRecord,
  readSharedStore,
  saveProjectById,
  updateProjectBcmVisibility,
  writeSharedRecord,
} from "./shared-file"
import type { ProjectStore, SavedProjectRecord } from "./project-store"

export const jsonProjectStore: ProjectStore = {
  backend: "json",
  async ensureProjectRegistry() {
    return ensureProjectRegistry()
  },
  async listProjectMetadata() {
    return listProjectMetadata()
  },
  async readProjectRecord(id: string) {
    return readProjectRecord(id)
  },
  async createEmptyProject(name: string, packageName: string, id = createProjectId(), now?: string) {
    return createEmptyProject(name, packageName, undefined, id, now)
  },
  async saveProjectById(record: SavedProjectRecord, now?: string) {
    return saveProjectById(record, undefined, now)
  },
  async writeSharedRecord(record: SavedProjectRecord) {
    return writeSharedRecord(record)
  },
  async activeProjectRecord(store) {
    return activeProjectRecord(store)
  },
  async listDownstreamScopes() {
    const store = readSharedStore()
    return Object.values(store.projects).flatMap((record) =>
      downstreamScopesFromRecord(record as Parameters<typeof downstreamScopesFromRecord>[0]),
    )
  },
  async saveBcmVisibility(row: BcmVisibility) {
    const store = readSharedStore()
    const current = store.projects[row.projectId]
    const existing = normalizeBcmVisibility(current && typeof current === "object" ? (current as { bcmVisibility?: unknown }).bcmVisibility : [])
    const key = `${row.projectId}\u001f${row.packageName}\u001f${row.bcmKey}`
    const visibility = [
      ...existing.filter((item) => `${item.projectId}\u001f${item.packageName}\u001f${item.bcmKey}` !== key && item.id !== row.id),
      row,
    ]
    const saved = updateProjectBcmVisibility(row.projectId, visibility)
    if (!saved.ok) return saved
    return { ok: true as const, visibility }
  },
}