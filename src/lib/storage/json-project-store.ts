import {
  activeProjectRecord,
  createEmptyProject,
  createProjectId,
  ensureProjectRegistry,
  listProjectMetadata,
  readProjectRecord,
  saveProjectById,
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
}