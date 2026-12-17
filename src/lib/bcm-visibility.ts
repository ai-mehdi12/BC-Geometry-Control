import type { UserRole } from "./auth/roles"

export const BCM_VISIBILITY_ROLE_DENIED = "Only a Supervisor can hide or restore a BCM."
export const BCM_HIDDEN_DENIED =
  "This BCM is hidden from Casting & Survey. Restore it in Preparation for Casting before changing casting or survey records."

export type BcmVisibility = {
  id: string
  projectId: string
  projectName: string
  packageName: string
  bcmKey: string
  bcmLabel: string
  hidden: boolean
  hiddenBy: string
  hiddenByName: string
  hiddenAt: string
  restoredBy: string
  restoredByName: string
  restoredAt: string
}

type RecordLike = {
  projectId?: unknown
  info?: { projectName?: unknown; packageName?: unknown }
  bcmVisibility?: unknown
}

export function normalizeBcmVisibility(value: unknown): BcmVisibility[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const rows: BcmVisibility[] = []
  for (const item of value) {
    const row = readVisibility(item)
    if (!row) continue
    const key = scopeKey(row.projectId, row.packageName, row.bcmKey)
    if (seen.has(key)) continue
    seen.add(key)
    rows.push(row)
  }
  return rows
}

export function bcmVisibilityFor(
  records: BcmVisibility[] | unknown,
  projectId: string,
  packageName: string,
  bcmKey: string,
) {
  const key = scopeKey(projectId, packageName, bcmKey)
  return normalizeBcmVisibility(records).find((row) => scopeKey(row.projectId, row.packageName, row.bcmKey) === key)
}

export function isBcmHidden(records: BcmVisibility[] | unknown, projectId: string, packageName: string, bcmKey: string) {
  return Boolean(bcmVisibilityFor(records, projectId, packageName, bcmKey)?.hidden)
}

export function hiddenBcmKeys(records: BcmVisibility[] | unknown, projectId: string, packageName: string) {
  const project = String(projectId || "").trim()
  const packageNameText = String(packageName || "").trim()
  return new Set(
    normalizeBcmVisibility(records)
      .filter((row) => row.hidden && row.projectId === project && row.packageName === packageNameText)
      .map((row) => row.bcmKey),
  )
}

export function withStoredBcmVisibility<T extends RecordLike>(previous: RecordLike | null | undefined, next: T): T {
  return { ...next, bcmVisibility: normalizeBcmVisibility(previous?.bcmVisibility) }
}

export function applyBcmVisibilityCommand(input: {
  action: "hide" | "restore"
  role: UserRole | null | undefined
  actorId: string
  actorName: string
  record: RecordLike
  bcmKey: string
  bcmLabel: string
  now: string
  id?: string
}): { ok: true; visibility: BcmVisibility[] } | { ok: false; status: 400 | 403; message: string } {
  if (input.role !== "SUPERVISOR") return { ok: false, status: 403, message: BCM_VISIBILITY_ROLE_DENIED }
  const bcmKey = String(input.bcmKey || "").trim()
  if (!bcmKey) return { ok: false, status: 400, message: "Select a BCM before changing its visibility." }
  const projectId = String(input.record.projectId || "").trim()
  const projectName = String(input.record.info?.projectName || "").trim()
  const packageName = String(input.record.info?.packageName || "").trim()
  if (!projectId || !projectName || !packageName) {
    return { ok: false, status: 400, message: "Save the project before changing BCM visibility." }
  }
  const current = normalizeBcmVisibility(input.record.bcmVisibility)
  const existing = current.find((row) => scopeKey(row.projectId, row.packageName, row.bcmKey) === scopeKey(projectId, packageName, bcmKey))
  if (input.action === "hide") {
    if (existing?.hidden) return { ok: true, visibility: current }
    const hidden: BcmVisibility = {
      id: existing?.id || input.id || createBcmVisibilityId(input.now),
      projectId,
      projectName,
      packageName,
      bcmKey,
      bcmLabel: String(input.bcmLabel || existing?.bcmLabel || bcmKey).trim(),
      hidden: true,
      hiddenBy: input.actorId,
      hiddenByName: input.actorName,
      hiddenAt: input.now,
      restoredBy: "",
      restoredByName: "",
      restoredAt: "",
    }
    return { ok: true, visibility: replaceRow(current, hidden) }
  }
  if (!existing?.hidden) return { ok: true, visibility: current }
  const restored: BcmVisibility = {
    ...existing,
    bcmLabel: String(input.bcmLabel || existing.bcmLabel || bcmKey).trim(),
    hidden: false,
    restoredBy: input.actorId,
    restoredByName: input.actorName,
    restoredAt: input.now,
  }
  return { ok: true, visibility: replaceRow(current, restored) }
}

export function createBcmVisibilityId(now = new Date().toISOString(), salt = Math.random().toString(36).slice(2, 8)) {
  return `bcmv_${Date.parse(now).toString(36)}_${salt}`
}

function replaceRow(rows: BcmVisibility[], next: BcmVisibility) {
  const key = scopeKey(next.projectId, next.packageName, next.bcmKey)
  const rest = rows.filter((row) => row.id !== next.id && scopeKey(row.projectId, row.packageName, row.bcmKey) !== key)
  return [...rest, next]
}

function scopeKey(projectId: string, packageName: string, bcmKey: string) {
  return [projectId, packageName, bcmKey].map((part) => String(part || "").trim()).join("\u001f")
}

function readVisibility(value: unknown): BcmVisibility | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<BcmVisibility>
  const id = String(raw.id || "").trim()
  const projectId = String(raw.projectId || "").trim()
  const packageName = String(raw.packageName || "").trim()
  const bcmKey = String(raw.bcmKey || "").trim()
  if (!id || !projectId || !packageName || !bcmKey || typeof raw.hidden !== "boolean") return null
  return {
    id,
    projectId,
    projectName: String(raw.projectName || "").trim(),
    packageName,
    bcmKey,
    bcmLabel: String(raw.bcmLabel || "").trim(),
    hidden: raw.hidden,
    hiddenBy: String(raw.hiddenBy || "").trim(),
    hiddenByName: String(raw.hiddenByName || "").trim(),
    hiddenAt: String(raw.hiddenAt || "").trim(),
    restoredBy: String(raw.restoredBy || "").trim(),
    restoredByName: String(raw.restoredByName || "").trim(),
    restoredAt: String(raw.restoredAt || "").trim(),
  }
}
