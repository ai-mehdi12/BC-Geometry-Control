import fs from "node:fs"
import { parseUserRole } from "../auth/roles"
import type { UserRecord } from "../auth/types"
import type { JsonImportPaths } from "./json-import-plan"
import type { ProjectMetadata } from "../storage/shared-file"

export type LoadedSharedStore = {
  active: string
  activeId: string
  savedAt: string
  registry: ProjectMetadata[]
  projects: Record<string, ProjectRecordLike>
  legacyByName: Record<string, unknown>
}

export type ProjectRecordLike = Record<string, unknown>

export type LoadedImportBundle = {
  store: LoadedSharedStore
  users: UserRecord[]
}

export function loadImportBundle(paths: JsonImportPaths): { ok: true; bundle: LoadedImportBundle } | { ok: false; message: string } {
  if (!fs.existsSync(paths.sharedProjectPath)) {
    return { ok: false, message: `Missing ${paths.sharedProjectPath}` }
  }
  if (!fs.existsSync(paths.usersPath)) {
    return { ok: false, message: `Missing ${paths.usersPath}` }
  }

  const rawStore = JSON.parse(fs.readFileSync(paths.sharedProjectPath, "utf8")) as {
    active?: string
    activeId?: string
    savedAt?: string
    registry?: ProjectMetadata[]
    projects?: Record<string, ProjectRecordLike>
    legacyByName?: Record<string, unknown>
  }

  const registry = Array.isArray(rawStore.registry) ? rawStore.registry : []
  const projects = rawStore.projects && typeof rawStore.projects === "object" ? rawStore.projects : {}
  const projectIds = registry.length ? registry.map((item) => item.id) : Object.keys(projects)

  for (const id of projectIds) {
    if (!projects[id]) return { ok: false, message: `Registry project ${id} is missing from projects map.` }
  }

  const usersRaw = JSON.parse(fs.readFileSync(paths.usersPath, "utf8")) as { users?: unknown[] }
  const users: UserRecord[] = []
  for (const row of usersRaw.users || []) {
    const parsed = parseUserRow(row)
    if (!parsed) return { ok: false, message: "users.json contains an invalid user row." }
    users.push(parsed)
  }

  const store: LoadedSharedStore = {
    active: String(rawStore.active || ""),
    activeId: String(rawStore.activeId || ""),
    savedAt: String(rawStore.savedAt || ""),
    registry: registry.length
      ? registry
      : projectIds.map((id) => {
          const record = projects[id]!
          const info = (record.info || {}) as { projectName?: string; packageName?: string }
          const stamp = rawStore.savedAt || new Date().toISOString()
          return {
            id,
            name: String(info.projectName || id).trim(),
            packageName: String(info.packageName || ""),
            createdAt: stamp,
            updatedAt: stamp,
          }
        }),
    projects,
    legacyByName: rawStore.legacyByName && typeof rawStore.legacyByName === "object" ? rawStore.legacyByName : {},
  }

  return { ok: true, bundle: { store, users } }
}

function parseUserRow(value: unknown): UserRecord | null {
  if (!value || typeof value !== "object") return null
  const row = value as UserRecord
  if (
    typeof row.id !== "string" ||
    typeof row.username !== "string" ||
    typeof row.fullName !== "string" ||
    typeof row.email !== "string" ||
    parseUserRole(row.role) === null ||
    typeof row.active !== "boolean" ||
    typeof row.passwordHash !== "string" ||
    typeof row.passwordSalt !== "string" ||
    typeof row.createdAt !== "string"
  ) {
    return null
  }
  return row
}