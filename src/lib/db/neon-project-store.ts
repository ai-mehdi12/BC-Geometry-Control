import type { DownstreamScope } from "../bc-bridge-approval"
import { normalizeBcmVisibility, type BcmVisibility } from "../bcm-visibility"
import {
  blankProjectRecord,
  createProjectId,
  projectIdentity,
  type ProjectMetadata,
  type SharedStore,
} from "../storage/shared-file"
import type { ProjectStore, SavedProjectRecord } from "../storage/project-store"
import { rebuildProjectRecordFromDb } from "./json-import-rebuild"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import { persistProjectRecord, updateWorkspacePointer } from "./neon-project-persist"
import { isoTimestampString } from "./timestamps"

const duplicateProjectMessage = "This project and package combination already exists."

export function createNeonProjectStore(databaseUrl = readDatabaseUrl()): ProjectStore {
  const url = databaseUrl

  function getSql() {
    const client = createNeonSql(url)
    if (!client) throw new Error("DATABASE_URL is not configured.")
    return client
  }

  async function loadRegistry(): Promise<ProjectMetadata[]> {
    const rows = await getSql()`
      SELECT id, project_name, package_name, created_at, updated_at
      FROM projects
      ORDER BY updated_at DESC
    `
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.project_name),
      packageName: String(row.package_name),
      createdAt: isoTimestampString(row.created_at),
      updatedAt: isoTimestampString(row.updated_at),
    }))
  }

  async function hasProjectIdentity(name: string, packageName: string, exceptId = "") {
    const key = projectIdentity(name, packageName)
    const registry = await loadRegistry()
    return registry.some((item) => item.id !== exceptId && projectIdentity(item.name, item.packageName) === key)
  }

  async function loadSharedStoreShell(): Promise<SharedStore> {
    const sql = getSql()
    const [registry, pointerRows] = await Promise.all([
      loadRegistry(),
      sql`SELECT active_project_id, active_project_name, saved_at FROM workspace_pointer WHERE id = 1`,
    ])
    const pointer = pointerRows[0]
    return {
      active: String(pointer?.active_project_name || ""),
      activeId: String(pointer?.active_project_id || ""),
      savedAt: pointer?.saved_at ? isoTimestampString(pointer.saved_at) : "",
      registry,
      projects: {},
    }
  }

  return {
    backend: "neon",

    async ensureProjectRegistry() {
      const store = await loadSharedStoreShell()
      return { store, backup: "" }
    },

    async listProjectMetadata() {
      return loadRegistry()
    },

    async readProjectRecord(id: string) {
      const sql = getSql()
      const [rows, record] = await Promise.all([
        sql`SELECT id, project_name, package_name, created_at, updated_at FROM projects WHERE id = ${id} LIMIT 1`,
        rebuildProjectRecordFromDb(id, url),
      ])
      const row = rows[0]
      if (!row || !record) return null
      const meta: ProjectMetadata = {
        id: String(row.id),
        name: String(row.project_name),
        packageName: String(row.package_name),
        createdAt: isoTimestampString(row.created_at),
        updatedAt: isoTimestampString(row.updated_at),
      }
      return { record, savedAt: meta.updatedAt, meta }
    },

    async createEmptyProject(name: string, packageName: string, id = createProjectId(), now = new Date().toISOString()) {
      const trimmed = String(name || "").trim()
      const pkg = String(packageName || "").trim()
      if (!trimmed || !pkg) return { ok: false as const, message: "Enter a project name and a package name." }
      if (await hasProjectIdentity(trimmed, pkg)) return { ok: false as const, message: duplicateProjectMessage }

      const meta: ProjectMetadata = { id, name: trimmed, packageName: pkg, createdAt: now, updatedAt: now }
      const record = blankProjectRecord(id, trimmed, pkg)
      try {
        await persistProjectRecord(meta, record, url)
        await updateWorkspacePointer({ activeProjectId: id, activeProjectName: trimmed, savedAt: now, databaseUrl: url })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { ok: false as const, message }
      }
      return { ok: true as const, id, savedAt: now, record }
    },

    async saveProjectById(record: SavedProjectRecord, now = new Date().toISOString()) {
      const id = String(record.projectId || "").trim()
      if (!id) return { ok: false as const, message: "That project is not in the registry." }
      const opened = await this.readProjectRecord(id)
      if (!opened?.meta) return { ok: false as const, message: "That project is not in the registry." }
      const meta = opened.meta
      const name = String(record.info?.projectName || meta.name).trim() || meta.name
      const pkg = String(record.info?.packageName || meta.packageName).trim()
      if (await hasProjectIdentity(name, pkg, id)) return { ok: false as const, message: duplicateProjectMessage }

      const nextMeta: ProjectMetadata = { ...meta, name, packageName: pkg, updatedAt: now }
      try {
        await persistProjectRecord(nextMeta, { ...record, projectId: id }, url)
        await updateWorkspacePointer({ activeProjectId: id, activeProjectName: name, savedAt: now, databaseUrl: url })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { ok: false as const, message }
      }
      return { ok: true as const, savedAt: now, active: name, activeId: id }
    },

    async writeSharedRecord(record: SavedProjectRecord) {
      const name = record.info?.projectName?.trim() || "untitled"
      const pkg = String(record.info?.packageName || "").trim()
      if (record.projectId) return this.saveProjectById(record)
      const registry = await loadRegistry()
      const match = registry.find((item) => projectIdentity(item.name, item.packageName) === projectIdentity(name, pkg))
      const store = await loadSharedStoreShell()
      if (match && store.activeId && match.id !== store.activeId) {
        return { ok: false as const, message: duplicateProjectMessage }
      }
      if (match) return this.saveProjectById({ ...record, projectId: match.id })
      if (store.activeId) return this.saveProjectById({ ...record, projectId: store.activeId })
      return { ok: false as const, message: "That project is not in the registry." }
    },

    async activeProjectRecord(store: SharedStore) {
      const activeId = store.activeId
      if (!activeId) return null
      const known = store.registry.find((item) => item.id === activeId)
      if (!known) {
        const opened = await this.readProjectRecord(activeId)
        return opened ? { record: opened.record, savedAt: opened.savedAt } : null
      }
      const record = await rebuildProjectRecordFromDb(activeId, url)
      if (!record) return null
      return { record, savedAt: known.updatedAt }
    },

    async deleteProjectById(id: string) {
      await getSql()`DELETE FROM projects WHERE id = ${id}`
    },

    async listDownstreamScopes() {
      const rows = await getSql()`
        SELECT scopes.project_id, scopes.project_name, scopes.package_name, scopes.bcm_key, scopes.source
        FROM (
          SELECT p.id AS project_id, p.project_name, p.package_name, a.bcm_key, 'approved' AS source
          FROM bc_bridge_approvals a
          INNER JOIN projects p ON p.id = a.project_id
          WHERE a.status = 'approved'
          UNION
          SELECT p.id, p.project_name, p.package_name, c.bcm_key, 'legacy'
          FROM casting_approvals c
          INNER JOIN projects p ON p.id = c.project_id
          UNION
          SELECT p.id, p.project_name, p.package_name, s.bcm_key, 'legacy'
          FROM survey_submissions s
          INNER JOIN projects p ON p.id = s.project_id
        ) scopes
        WHERE NOT EXISTS (
          SELECT 1 FROM bcm_downstream_visibility v
          WHERE v.project_id = scopes.project_id
            AND v.package_name = scopes.package_name
            AND v.bcm_key = scopes.bcm_key
            AND v.hidden = true
        )
      `
      const scopes = new Map<string, DownstreamScope>()
      for (const row of rows) {
        const scope: DownstreamScope = {
          projectId: String(row.project_id),
          projectName: String(row.project_name),
          packageName: String(row.package_name),
          bcmKey: String(row.bcm_key),
          source: row.source === "approved" ? "approved" : "legacy",
        }
        const key = `${scope.projectId}\u001f${scope.bcmKey}`
        const current = scopes.get(key)
        if (!current || scope.source === "approved") scopes.set(key, scope)
      }
      return [...scopes.values()]
    },

    async saveBcmVisibility(row: BcmVisibility) {
      const sql = getSql()
      const hiddenAt = row.hiddenAt ? new Date(row.hiddenAt).toISOString() : null
      const restoredAt = row.restoredAt ? new Date(row.restoredAt).toISOString() : null
      await sql`
        INSERT INTO bcm_downstream_visibility (
          id, project_id, package_name, bcm_key, bcm_label, hidden,
          hidden_by, hidden_by_name, hidden_at, restored_by, restored_by_name, restored_at
        )
        VALUES (
          ${row.id}, ${row.projectId}, ${row.packageName}, ${row.bcmKey}, ${row.bcmLabel}, ${row.hidden},
          ${row.hiddenBy}, ${row.hiddenByName}, ${hiddenAt}, ${row.restoredBy}, ${row.restoredByName}, ${restoredAt}
        )
        ON CONFLICT (project_id, package_name, bcm_key) DO UPDATE SET
          bcm_label = EXCLUDED.bcm_label,
          hidden = EXCLUDED.hidden,
          hidden_by = EXCLUDED.hidden_by,
          hidden_by_name = EXCLUDED.hidden_by_name,
          hidden_at = EXCLUDED.hidden_at,
          restored_by = EXCLUDED.restored_by,
          restored_by_name = EXCLUDED.restored_by_name,
          restored_at = EXCLUDED.restored_at
      `
      const rows = await sql`
        SELECT * FROM bcm_downstream_visibility WHERE project_id = ${row.projectId} ORDER BY hidden_at ASC
      `
      return { ok: true as const, visibility: visibilityFromRows(rows) }
    },
  }
}

function visibilityFromRows(rows: Record<string, unknown>[]): BcmVisibility[] {
  return normalizeBcmVisibility(
    rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      projectName: "",
      packageName: String(row.package_name),
      bcmKey: String(row.bcm_key),
      bcmLabel: String(row.bcm_label || ""),
      hidden: Boolean(row.hidden),
      hiddenBy: String(row.hidden_by || ""),
      hiddenByName: String(row.hidden_by_name || ""),
      hiddenAt: isoTimestampString(row.hidden_at),
      restoredBy: String(row.restored_by || ""),
      restoredByName: String(row.restored_by_name || ""),
      restoredAt: isoTimestampString(row.restored_at),
    })),
  )
}

export const neonProjectStore = createNeonProjectStore()