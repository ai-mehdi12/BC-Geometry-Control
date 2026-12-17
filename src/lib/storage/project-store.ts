import type { DownstreamScope } from "../bc-bridge-approval"
import type { BcmVisibility } from "../bcm-visibility"
import type { ProjectMetadata, SharedStore } from "./shared-file"

export type SavedProjectRecord = {
  projectId?: string
  info?: { projectName?: string; packageName?: string }
  [key: string]: unknown
}

export type EnsureRegistryResult = { store: SharedStore; backup: string }

export type CreateProjectResult =
  | { ok: true; id: string; savedAt: string; record: SavedProjectRecord }
  | { ok: false; message: string }

export type SaveProjectResult =
  | { ok: true; savedAt: string; active?: string; activeId?: string }
  | { ok: false; message: string }

export interface ProjectStore {
  readonly backend: "json" | "neon"
  ensureProjectRegistry(): Promise<EnsureRegistryResult>
  listProjectMetadata(): Promise<ProjectMetadata[]>
  readProjectRecord(id: string): Promise<{ record: SavedProjectRecord; savedAt: string; meta?: ProjectMetadata } | null>
  createEmptyProject(name: string, packageName: string, id?: string, now?: string): Promise<CreateProjectResult>
  saveProjectById(record: SavedProjectRecord, now?: string): Promise<SaveProjectResult>
  writeSharedRecord(record: SavedProjectRecord): Promise<SaveProjectResult>
  activeProjectRecord(store: SharedStore): Promise<{ record: SavedProjectRecord; savedAt: string } | null>
  /** Approved BC Bridge pairs, plus BCM pairs that already have casting or survey records. */
  listDownstreamScopes(): Promise<DownstreamScope[]>
  /** Write BCM visibility only. Does not rewrite engineering, casting, or survey rows. */
  saveBcmVisibility(row: BcmVisibility): Promise<{ ok: true; visibility: BcmVisibility[] } | { ok: false; message: string }>
  /** Remove an isolated test project and dependents (Neon only; no-op on JSON paths). */
  deleteProjectById?(id: string): Promise<void>
}