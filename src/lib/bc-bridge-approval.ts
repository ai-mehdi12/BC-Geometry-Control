import { BCM_HIDDEN_DENIED, hiddenBcmKeys, isBcmHidden } from "./bcm-visibility"
import { normalizeCastingApprovals } from "./casting-approval"
import { reconcileCamber, type ControlLineGroup } from "./control-line"
import type { UserRole } from "./auth/roles"
import { normalizeSurveys } from "./survey-submission"

export const SAVE_BEFORE_BC_BRIDGE =
  "Save the Control Line and Preparation data with Apply before approving this BCM."
export const CONTROL_LINE_REQUIRED = "Camber approval is required for this BCM."
export const BC_BRIDGE_ROLE_DENIED = "Only a Supervisor can approve or cancel a BC Bridge."
export const BC_BRIDGE_DOWNSTREAM_DENIED =
  "This BCM is not an approved BC Bridge. Approve it in Preparation for Casting before changing casting or survey records."
export const BC_BRIDGE_REVOKE_BLOCKED =
  "This BCM already has casting approvals or submitted surveys. Resolve those downstream records through an authorized controlled procedure before cancelling BC Bridge approval. Existing records were not deleted."

export type BcBridgeStatus = "approved" | "revoked"

export type BcBridgeApproval = {
  id: string
  projectId: string
  projectName: string
  packageName: string
  bcmKey: string
  bcmLabel: string
  status: BcBridgeStatus
  approvedBy: string
  approvedByName: string
  approvedAt: string
  revokedBy: string
  revokedByName: string
  revokedAt: string
}

export type DownstreamScope = {
  projectId: string
  projectName: string
  packageName: string
  bcmKey: string
  source: "approved" | "legacy"
}

type RecordLike = {
  projectId?: unknown
  info?: { projectName?: unknown; packageName?: unknown }
  bcBridgeApprovals?: unknown
  bcmVisibility?: unknown
  castingApproval?: unknown
  surveys?: unknown
}

export function normalizeBcBridgeApprovals(value: unknown): BcBridgeApproval[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const rows: BcBridgeApproval[] = []
  for (const item of value) {
    const row = readApproval(item)
    if (!row) continue
    const key = scopeKey(row.projectId, row.packageName, row.bcmKey)
    if (seen.has(key)) continue
    seen.add(key)
    rows.push(row)
  }
  return rows
}

export function activeBcBridgeApproval(
  records: BcBridgeApproval[] | unknown,
  projectId: string,
  packageName: string,
  bcmKey: string,
) {
  const key = scopeKey(projectId, packageName, bcmKey)
  return normalizeBcBridgeApprovals(records).find(
    (row) => row.status === "approved" && scopeKey(row.projectId, row.packageName, row.bcmKey) === key,
  )
}

export function controlLineReadyForApproval(input: {
  nodeIds: string[]
  savedGroup: ControlLineGroup | undefined
  draftMatchesSaved: boolean
  preparationSaved: boolean
}): { ok: true } | { ok: false; message: string } {
  if (!input.preparationSaved || !input.draftMatchesSaved) {
    return { ok: false, message: SAVE_BEFORE_BC_BRIDGE }
  }
  if (!input.nodeIds.length) return { ok: false, message: "Apply segment lengths before approving this BCM." }
  const reconciled = reconcileCamber(input.savedGroup, input.nodeIds)
  if (!reconciled.hasGroup) return { ok: false, message: CONTROL_LINE_REQUIRED }
  if (reconciled.review) return { ok: false, message: reconciled.review }
  return { ok: true }
}

export function bcmHasDownstreamRecords(record: RecordLike | null | undefined, bcmKey: string) {
  const key = String(bcmKey || "").trim()
  if (!key || !record) return false
  const casting = normalizeCastingApprovals(record.castingApproval)
  for (const list of Object.values(casting.byScope)) {
    if (list.some((row) => row.bcmKey === key)) return true
  }
  const surveys = normalizeSurveys(record.surveys)
  const group = surveys.byGroup[key]
  if (!group) return false
  return Object.values(group.nodes).some((node) => Boolean(node.approved) || node.history.length > 0)
}

export function downstreamScopesFromRecord(record: RecordLike | null | undefined): DownstreamScope[] {
  if (!record) return []
  const projectId = String(record.projectId || "").trim()
  const projectName = String(record.info?.projectName || "").trim()
  const packageName = String(record.info?.packageName || "").trim()
  if (!projectId || !projectName || !packageName) return []
  const scopes: DownstreamScope[] = []
  const seen = new Set<string>()
  for (const row of normalizeBcBridgeApprovals(record.bcBridgeApprovals)) {
    if (row.status !== "approved" || row.projectId !== projectId || row.packageName !== packageName) continue
    if (!row.bcmKey || seen.has(row.bcmKey)) continue
    seen.add(row.bcmKey)
    scopes.push({ projectId, projectName, packageName, bcmKey: row.bcmKey, source: "approved" })
  }
  const casting = normalizeCastingApprovals(record.castingApproval)
  for (const list of Object.values(casting.byScope)) {
    for (const row of list) addLegacy(scopes, seen, projectId, projectName, packageName, row.bcmKey)
  }
  const surveys = normalizeSurveys(record.surveys)
  for (const [bcmKey, group] of Object.entries(surveys.byGroup)) {
    const submitted = Object.values(group.nodes).some((node) => Boolean(node.approved) || node.history.length > 0)
    if (submitted) addLegacy(scopes, seen, projectId, projectName, packageName, bcmKey)
  }
  const hidden = hiddenBcmKeys(record.bcmVisibility, projectId, packageName)
  return scopes.filter((scope) => !hidden.has(scope.bcmKey))
}

export function withStoredBcBridgeApprovals<T extends RecordLike>(previous: RecordLike | null | undefined, next: T): T {
  return { ...next, bcBridgeApprovals: normalizeBcBridgeApprovals(previous?.bcBridgeApprovals) }
}

export function downstreamWriteBlock(previous: RecordLike | null | undefined, next: RecordLike | null | undefined) {
  const before = previous || {}
  const after = next || {}
  const projectId = String(after.projectId || before.projectId || "").trim()
  const packageName = String(after.info?.packageName || before.info?.packageName || "").trim()
  const keys = new Set([...changedCastingKeys(before, after), ...changedSurveyKeys(before, after)])
  for (const bcmKey of keys) {
    if (isBcmHidden(before.bcmVisibility, projectId, packageName, bcmKey)) return BCM_HIDDEN_DENIED
    const approved = Boolean(activeBcBridgeApproval(before.bcBridgeApprovals, projectId, packageName, bcmKey))
    if (approved || bcmHasDownstreamRecords(before, bcmKey)) continue
    return BC_BRIDGE_DOWNSTREAM_DENIED
  }
  return null
}

export function applyBcBridgeCommand(input: {
  action: "approve" | "revoke"
  role: UserRole | null | undefined
  actorId: string
  actorName: string
  record: RecordLike
  bcmKey: string
  bcmLabel: string
  now: string
  id?: string
  ready: { ok: true } | { ok: false; message: string }
}): { ok: true; record: RecordLike } | { ok: false; status: 400 | 403; message: string } {
  if (input.role !== "SUPERVISOR") return { ok: false, status: 403, message: BC_BRIDGE_ROLE_DENIED }
  const bcmKey = String(input.bcmKey || "").trim()
  if (!bcmKey) return { ok: false, status: 400, message: "Select a BCM before approving the BC Bridge." }
  const projectId = String(input.record.projectId || "").trim()
  const projectName = String(input.record.info?.projectName || "").trim()
  const packageName = String(input.record.info?.packageName || "").trim()
  if (!projectId || !projectName || !packageName) {
    return { ok: false, status: 400, message: "Save the project before approving the BC Bridge." }
  }
  const current = normalizeBcBridgeApprovals(input.record.bcBridgeApprovals)
  const existing = current.find((row) => scopeKey(row.projectId, row.packageName, row.bcmKey) === scopeKey(projectId, packageName, bcmKey))
  if (input.action === "approve") {
    if (!input.ready.ok) return { ok: false, status: 400, message: input.ready.message }
    if (existing?.status === "approved") return { ok: true, record: { ...input.record, bcBridgeApprovals: current } }
    const next: BcBridgeApproval = {
      id: existing?.id || input.id || createBcBridgeId(input.now),
      projectId,
      projectName,
      packageName,
      bcmKey,
      bcmLabel: String(input.bcmLabel || existing?.bcmLabel || bcmKey).trim(),
      status: "approved",
      approvedBy: input.actorId,
      approvedByName: input.actorName,
      approvedAt: input.now,
      revokedBy: "",
      revokedByName: "",
      revokedAt: "",
    }
    const rest = current.filter((row) => row.id !== next.id && scopeKey(row.projectId, row.packageName, row.bcmKey) !== scopeKey(projectId, packageName, bcmKey))
    return { ok: true, record: { ...input.record, bcBridgeApprovals: [...rest, next] } }
  }
  if (!existing || existing.status !== "approved") {
    return { ok: false, status: 400, message: "This BCM does not have an active BC Bridge approval." }
  }
  if (bcmHasDownstreamRecords(input.record, bcmKey)) {
    return { ok: false, status: 400, message: BC_BRIDGE_REVOKE_BLOCKED }
  }
  const revoked: BcBridgeApproval = {
    ...existing,
    status: "revoked",
    revokedBy: input.actorId,
    revokedByName: input.actorName,
    revokedAt: input.now,
  }
  return {
    ok: true,
    record: {
      ...input.record,
      bcBridgeApprovals: current.map((row) => (row.id === existing.id ? revoked : row)),
    },
  }
}

export function createBcBridgeId(now = new Date().toISOString(), salt = Math.random().toString(36).slice(2, 8)) {
  return `bcb_${Date.parse(now).toString(36)}_${salt}`
}

function addLegacy(
  scopes: DownstreamScope[],
  seen: Set<string>,
  projectId: string,
  projectName: string,
  packageName: string,
  bcmKey: string,
) {
  const key = String(bcmKey || "").trim()
  if (!key || seen.has(key)) return
  seen.add(key)
  scopes.push({ projectId, projectName, packageName, bcmKey: key, source: "legacy" })
}

function scopeKey(projectId: string, packageName: string, bcmKey: string) {
  return [projectId, packageName, bcmKey].map((part) => String(part || "").trim()).join("\u001f")
}

function readApproval(value: unknown): BcBridgeApproval | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<BcBridgeApproval>
  const id = String(raw.id || "").trim()
  const projectId = String(raw.projectId || "").trim()
  const packageName = String(raw.packageName || "").trim()
  const bcmKey = String(raw.bcmKey || "").trim()
  const approvedAt = String(raw.approvedAt || "").trim()
  const status = raw.status === "revoked" ? "revoked" : raw.status === "approved" ? "approved" : ""
  if (!id || !projectId || !packageName || !bcmKey || !approvedAt || !status) return null
  if (!Number.isFinite(Date.parse(approvedAt))) return null
  return {
    id,
    projectId,
    projectName: String(raw.projectName || "").trim(),
    packageName,
    bcmKey,
    bcmLabel: String(raw.bcmLabel || "").trim(),
    status,
    approvedBy: String(raw.approvedBy || "").trim(),
    approvedByName: String(raw.approvedByName || "").trim(),
    approvedAt,
    revokedBy: String(raw.revokedBy || "").trim(),
    revokedByName: String(raw.revokedByName || "").trim(),
    revokedAt: String(raw.revokedAt || "").trim(),
  }
}

function changedCastingKeys(previous: RecordLike, next: RecordLike) {
  const before = castingByBcm(previous)
  const after = castingByBcm(next)
  return changedKeys(before, after)
}

function changedSurveyKeys(previous: RecordLike, next: RecordLike) {
  const before = surveyByBcm(previous)
  const after = surveyByBcm(next)
  return changedKeys(before, after)
}

function changedKeys(before: Map<string, string>, after: Map<string, string>) {
  const keys = new Set([...before.keys(), ...after.keys()])
  const changed: string[] = []
  for (const key of keys) {
    if ((before.get(key) || "") !== (after.get(key) || "")) changed.push(key)
  }
  return changed
}

function castingByBcm(record: RecordLike) {
  const map = new Map<string, string>()
  const casting = normalizeCastingApprovals(record.castingApproval)
  for (const list of Object.values(casting.byScope)) {
    for (const row of list) {
      const current = map.get(row.bcmKey) || ""
      map.set(row.bcmKey, `${current}|${row.id}:${row.status}:${row.revision}`)
    }
  }
  return map
}

function surveyByBcm(record: RecordLike) {
  const map = new Map<string, string>()
  const surveys = normalizeSurveys(record.surveys)
  for (const [bcmKey, group] of Object.entries(surveys.byGroup)) {
    const submitted = Object.values(group.nodes)
      .filter((node) => Boolean(node.approved) || node.history.length > 0)
      .map((node) => ({ id: node.nodeId, approved: node.approved, history: node.history }))
    if (submitted.length) map.set(bcmKey, JSON.stringify(submitted))
  }
  return map
}
