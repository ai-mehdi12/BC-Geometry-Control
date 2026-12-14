/**
 * Casting approval history for a saved F/T setting.
 * This module reads the saved F/T record and does not recalculate its targets.
 */

import { canApproveCasting, canCancelCasting } from "./auth/permissions"
import type { UserRole } from "./auth/roles"
import { normalizeFormTraveller, type FtRecord, type FtState, type FtTriple } from "./form-traveller"
import type { FormSettingSnapshot } from "./form-setting-sheet"

export const UNASSIGNED_ACTOR = "unassigned"

export type CastingActor = { userId: string | null | undefined }

export type CastingApprovalStatus = "approved" | "cancelled"

export type CastingHistory = {
  targetZ: FtTriple
  targetY: FtTriple
  surveyZ: FtTriple
  surveyY: FtTriple
  errorZ: FtTriple
  errorY: FtTriple
}

export type CastingApproval = {
  id: string
  projectId: string
  projectName: string
  packageName: string
  bcmKey: string
  bcmLabel: string
  existingNodeId: string
  existingLabel: string
  nextNodeId: string
  nextLabel: string
  surveyRecordId: string
  stageName: string
  /** Construction-stage row locked for the future survey of this next joint. */
  surveyStageId: string
  surveyStageName: string
  surveyedOn: string
  sourceRecordId: string
  settingOutZ: FtTriple
  settingOutY: FtTriple
  siteZ: FtTriple
  siteY: FtTriple
  wetConcreteZ: FtTriple
  targetZ: FtTriple
  targetY: FtTriple
  history: CastingHistory
  revision: number
  status: CastingApprovalStatus
  approvedAt: string
  approvedBy: string
  cancelledAt: string
  cancelledBy: string
  cancellationReason: string
  /** Frozen form-setting coordinates. Absent on approvals saved before this sheet existed. */
  formSetting: FormSettingSnapshot | null
}

export type CastingApprovalState = {
  byScope: Record<string, CastingApproval[]>
}

export type CastingWorkflow = "draft" | "saved" | "approved" | "cancelled"

const SIDES = ["west", "center", "east"] as const

export function defaultCastingApprovals(): CastingApprovalState {
  return { byScope: {} }
}

function finiteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  return value
}

function readTriple(value: unknown): FtTriple {
  const raw = value as Partial<FtTriple> | null | undefined
  return {
    west: finiteNumber(raw?.west),
    center: finiteNumber(raw?.center),
    east: finiteNumber(raw?.east),
  }
}

function readFormSetting(value: unknown): FormSettingSnapshot | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<FormSettingSnapshot>
  return {
    pier: String(raw.pier || ""),
    segment: String(raw.segment || ""),
    x: readTriple(raw.x),
    y: readTriple(raw.y),
    z: readTriple(raw.z),
  }
}

function readHistory(value: unknown): CastingHistory {
  const raw = value as Partial<CastingHistory> | null | undefined
  return {
    targetZ: readTriple(raw?.targetZ),
    targetY: readTriple(raw?.targetY),
    surveyZ: readTriple(raw?.surveyZ),
    surveyY: readTriple(raw?.surveyY),
    errorZ: readTriple(raw?.errorZ),
    errorY: readTriple(raw?.errorY),
  }
}

export function castingActorId(actor: CastingActor | null | undefined) {
  const id = String(actor?.userId || "").trim()
  return id || UNASSIGNED_ACTOR
}

/** Role authority is enforced before approval is written to the project record. */
export function authorizeCastingApproval(
  _actor: CastingActor | null | undefined,
  role?: UserRole | null,
): { ok: true } | { ok: false; message: string } {
  if (role && !canApproveCasting(role)) return { ok: false, message: "Only a Supervisor can approve casting." }
  return { ok: true }
}

/** Role authority is enforced before cancellation is written to the project record. */
export function authorizeCastingCancellation(
  _actor: CastingActor | null | undefined,
  role?: UserRole | null,
): { ok: true } | { ok: false; message: string } {
  if (role && !canCancelCasting(role)) return { ok: false, message: "Only a Supervisor can cancel casting approval." }
  return { ok: true }
}

export function castingScopeKey(projectId: string, packageName: string, bcmKey: string, nextNodeId: string) {
  return [projectId, packageName, bcmKey, nextNodeId].map((part) => String(part || "").trim()).join("\u001f")
}

function readApproval(value: unknown): CastingApproval | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<CastingApproval>
  const id = String(raw.id || "").trim()
  const nextNodeId = String(raw.nextNodeId || "").trim()
  const approvedAt = String(raw.approvedAt || "").trim()
  const status = raw.status === "cancelled" ? "cancelled" : raw.status === "approved" ? "approved" : ""
  if (!id || !nextNodeId || !approvedAt || !status) return null
  const revision = Number(raw.revision)
  if (!Number.isInteger(revision) || revision < 0) return null
  return {
    id,
    projectId: String(raw.projectId || ""),
    projectName: String(raw.projectName || ""),
    packageName: String(raw.packageName || ""),
    bcmKey: String(raw.bcmKey || ""),
    bcmLabel: String(raw.bcmLabel || ""),
    existingNodeId: String(raw.existingNodeId || ""),
    existingLabel: String(raw.existingLabel || ""),
    nextNodeId,
    nextLabel: String(raw.nextLabel || ""),
    surveyRecordId: String(raw.surveyRecordId || ""),
    stageName: String(raw.stageName || ""),
    surveyStageId: String(raw.surveyStageId || ""),
    surveyStageName: String(raw.surveyStageName || ""),
    surveyedOn: String(raw.surveyedOn || ""),
    sourceRecordId: String(raw.sourceRecordId || ""),
    settingOutZ: readTriple(raw.settingOutZ),
    settingOutY: readTriple(raw.settingOutY),
    siteZ: readTriple(raw.siteZ),
    siteY: readTriple(raw.siteY),
    wetConcreteZ: readTriple(raw.wetConcreteZ),
    targetZ: readTriple(raw.targetZ),
    targetY: readTriple(raw.targetY),
    history: readHistory(raw.history),
    revision,
    status,
    approvedAt,
    approvedBy: String(raw.approvedBy || UNASSIGNED_ACTOR),
    cancelledAt: String(raw.cancelledAt || ""),
    cancelledBy: String(raw.cancelledBy || ""),
    cancellationReason: String(raw.cancellationReason || ""),
    formSetting: readFormSetting(raw.formSetting),
  }
}

export function normalizeCastingApprovals(value: unknown): CastingApprovalState {
  if (!value || typeof value !== "object") return defaultCastingApprovals()
  const raw = value as Partial<CastingApprovalState>
  const byScope: Record<string, CastingApproval[]> = {}
  for (const [key, list] of Object.entries(raw.byScope || {})) {
    if (!key || !Array.isArray(list)) continue
    const records = list.map(readApproval).filter((record): record is CastingApproval => Boolean(record))
    if (records.length) byScope[key] = records
  }
  return { byScope }
}

export function castingApprovalsFor(
  state: CastingApprovalState | null | undefined,
  projectId: string,
  packageName: string,
  bcmKey: string,
  nextNodeId: string,
) {
  const normalized = normalizeCastingApprovals(state)
  return normalized.byScope[castingScopeKey(projectId, packageName, bcmKey, nextNodeId)] || []
}

/** The active approval's stage, when that exact stage row is still defined. A missing or renamed row is not replaced. */
export function approvedSurveyStage(
  approval: Pick<CastingApproval, "id" | "status" | "surveyStageId" | "surveyStageName"> | null | undefined,
  stages: { id: string; name: string }[],
) {
  if (!approval || approval.status !== "approved") return null
  const stageId = String(approval.surveyStageId || "")
  const stageName = String(approval.surveyStageName || "")
  if (!stageId || !stageName) return null
  const stage = stages.find((item) => item.id === stageId && item.name === stageName)
  if (!stage) return null
  return { approvalId: approval.id, stageId, stageName }
}

export function activeCastingApproval(records: CastingApproval[]) {
  const active = records.filter((record) => record.status === "approved")
  return active.length ? active[active.length - 1] : null
}

/** Approvals that were active before and are not active after. Cancelling one does not restore its survey. */
export function lostActiveCastingApprovals(
  before: CastingApprovalState | null | undefined,
  after: CastingApprovalState | null | undefined,
) {
  const previous = normalizeCastingApprovals(before)
  const next = normalizeCastingApprovals(after)
  const lost: CastingApproval[] = []
  for (const [key, records] of Object.entries(previous.byScope)) {
    const active = activeCastingApproval(records)
    if (!active) continue
    if (!activeCastingApproval(next.byScope[key] || [])) lost.push(active)
  }
  return lost
}

export function latestCastingApproval(records: CastingApproval[]) {
  return records.length ? records[records.length - 1] : null
}

export function castingWorkflow(input: { saved: boolean; unsaved: boolean; records: CastingApproval[] }): CastingWorkflow {
  if (activeCastingApproval(input.records)) return "approved"
  if (latestCastingApproval(input.records)?.status === "cancelled") return "cancelled"
  if (!input.saved || input.unsaved) return "draft"
  return "saved"
}

function sideLabel(side: (typeof SIDES)[number]) {
  if (side === "west") return "West"
  if (side === "center") return "Center"
  return "East"
}

function savedValueMessage(record: FtRecord) {
  for (const side of SIDES) {
    if (record.siteZ[side] == null) return `Site Adjustment Z for ${sideLabel(side)} is required before approval.`
    if (record.siteY[side] == null) return `Site Adjustment Y for ${sideLabel(side)} is required before approval.`
    if (record.wetConcreteZ[side] == null) return `F/T Deflection by WC for ${sideLabel(side)} is required before approval.`
    if (record.targetZ[side] == null) return `F/T Setting Target Z for ${sideLabel(side)} is not available.`
    if (record.targetY[side] == null) return `F/T Setting Target Y for ${sideLabel(side)} is not available.`
  }
  return ""
}

function carriesPreviousJoint(record: FtRecord) {
  return Boolean(String(record.existingNodeId || "").trim() || String(record.surveyRecordId || "").trim())
}

export function castingApprovalGate(input: {
  record: FtRecord | null
  unsaved: boolean
  saving: boolean
  records: CastingApproval[]
  /** The selected node is its own Segment reference, so a previous survey is not required. */
  selfReferenced?: boolean
}): { ok: true; missingSurvey: boolean } | { ok: false; message: string } {
  if (input.saving) return { ok: false, message: "Apply is still saving this F/T setting." }
  if (activeCastingApproval(input.records)) return { ok: false, message: "This F/T setting is already approved for casting." }
  if (!input.record || input.unsaved) return { ok: false, message: "Apply the F/T setting before approving it for casting." }
  const latest = latestCastingApproval(input.records)
  if (latest?.status === "cancelled" && latest.sourceRecordId === input.record.id) {
    return { ok: false, message: "Apply the revised F/T setting before approving it again." }
  }
  const missing = savedValueMessage(input.record)
  if (missing) return { ok: false, message: missing }
  if (input.selfReferenced && carriesPreviousJoint(input.record)) {
    return { ok: false, message: "Apply the F/T setting for this initial reference node before approval." }
  }
  return { ok: true, missingSurvey: input.selfReferenced ? false : !String(input.record.surveyRecordId || "").trim() }
}

function copyRecordValues(record: FtRecord) {
  return {
    settingOutZ: readTriple(record.settingOutZ),
    settingOutY: readTriple(record.settingOutY),
    siteZ: readTriple(record.siteZ),
    siteY: readTriple(record.siteY),
    wetConcreteZ: readTriple(record.wetConcreteZ),
    targetZ: readTriple(record.targetZ),
    targetY: readTriple(record.targetY),
  }
}

export function approveCastingRecord(input: {
  state: CastingApprovalState | null | undefined
  record: FtRecord
  history: CastingHistory
  projectName?: string
  bcmLabel: string
  existingLabel: string
  nextLabel: string
  formSetting?: FormSettingSnapshot | null
  actor?: CastingActor | null
  role?: UserRole | null
  approvedAt?: string
  confirmMissingSurvey?: boolean
  /** Initial reference node. Previous joint, survey, and erection-error fields are not stored. */
  selfReferenced?: boolean
}): { ok: true; state: CastingApprovalState; approval: CastingApproval } | { ok: false; message: string } {
  const allowed = authorizeCastingApproval(input.actor, input.role)
  if (!allowed.ok) return allowed
  const current = normalizeCastingApprovals(input.state)
  const projectId = String(input.record.projectId || "")
  const packageName = String(input.record.packageName || "")
  const bcmKey = String(input.record.bcmKey || "")
  const nextNodeId = String(input.record.nextNodeId || "")
  if (!projectId || !bcmKey || !nextNodeId) return { ok: false, message: "The saved F/T setting does not identify a project, BCM, and segment." }
  const key = castingScopeKey(projectId, packageName, bcmKey, nextNodeId)
  const records = current.byScope[key] || []
  if (activeCastingApproval(records)) return { ok: false, message: "This F/T setting is already approved for casting." }
  const latest = latestCastingApproval(records)
  if (latest?.status === "cancelled" && latest.sourceRecordId === input.record.id) {
    return { ok: false, message: "Apply the revised F/T setting before approving it again." }
  }
  const missing = savedValueMessage(input.record)
  if (missing) return { ok: false, message: missing }
  const selfReferenced = Boolean(input.selfReferenced)
  if (selfReferenced && carriesPreviousJoint(input.record)) {
    return { ok: false, message: "Apply the F/T setting for this initial reference node before approval." }
  }
  if (!selfReferenced && !String(input.record.surveyRecordId || "").trim() && !input.confirmMissingSurvey) {
    return { ok: false, message: "No submitted survey record is available for the existing segment. Confirm that approval explicitly." }
  }
  const revision = records.reduce((highest, record) => Math.max(highest, record.revision), -1) + 1
  const approvedAt = input.approvedAt || new Date().toISOString()
  const approval: CastingApproval = {
    id: `${key}::rev${revision}::${approvedAt}`,
    projectId,
    projectName: String(input.projectName || ""),
    packageName,
    bcmKey,
    bcmLabel: String(input.bcmLabel || ""),
    existingNodeId: selfReferenced ? "" : String(input.record.existingNodeId || ""),
    existingLabel: selfReferenced ? "" : String(input.existingLabel || ""),
    nextNodeId,
    nextLabel: String(input.nextLabel || ""),
    surveyRecordId: selfReferenced ? "" : String(input.record.surveyRecordId || ""),
    stageName: selfReferenced ? "" : String(input.record.stageName || ""),
    surveyStageId: String(input.record.surveyStageId || ""),
    surveyStageName: String(input.record.surveyStageName || ""),
    surveyedOn: selfReferenced ? "" : String(input.record.surveyedOn || ""),
    sourceRecordId: String(input.record.id || ""),
    ...copyRecordValues(input.record),
    history: selfReferenced ? readHistory(null) : readHistory(input.history),
    revision,
    status: "approved",
    approvedAt,
    approvedBy: castingActorId(input.actor),
    cancelledAt: "",
    cancelledBy: "",
    cancellationReason: "",
    formSetting: readFormSetting(input.formSetting),
  }
  return {
    ok: true,
    approval,
    state: { byScope: { ...current.byScope, [key]: [...records, approval] } },
  }
}

export function cancelCastingApproval(input: {
  state: CastingApprovalState | null | undefined
  projectId: string
  packageName: string
  bcmKey: string
  nextNodeId: string
  reason: string
  actor?: CastingActor | null
  role?: UserRole | null
  cancelledAt?: string
}): { ok: true; state: CastingApprovalState; approval: CastingApproval } | { ok: false; message: string } {
  const allowed = authorizeCastingCancellation(input.actor, input.role)
  if (!allowed.ok) return allowed
  const reason = String(input.reason || "").trim()
  if (!reason) return { ok: false, message: "Enter a reason for cancelling the casting approval." }
  const current = normalizeCastingApprovals(input.state)
  const key = castingScopeKey(input.projectId, input.packageName, input.bcmKey, input.nextNodeId)
  const records = current.byScope[key] || []
  const active = activeCastingApproval(records)
  if (!active) return { ok: false, message: "There is no casting approval to cancel for this segment." }
  const cancelledAt = input.cancelledAt || new Date().toISOString()
  const approval: CastingApproval = {
    ...active,
    status: "cancelled",
    cancelledAt,
    cancelledBy: castingActorId(input.actor),
    cancellationReason: reason,
  }
  return {
    ok: true,
    approval,
    state: {
      byScope: {
        ...current.byScope,
        [key]: records.map((record) => (record.id === active.id ? approval : record)),
      },
    },
  }
}

export function formTravellerChangeBlocked(
  approvals: CastingApprovalState | null | undefined,
  projectId: string,
  packageName: string,
  before: FtState | null | undefined,
  after: FtState | null | undefined,
) {
  const history = normalizeCastingApprovals(approvals)
  const left = normalizeFormTraveller(before)
  const right = normalizeFormTraveller(after)
  for (const records of Object.values(history.byScope)) {
    for (const approval of records) {
      if (approval.status !== "approved") continue
      if (approval.projectId !== String(projectId || "") || approval.packageName !== String(packageName || "")) continue
      const previous = left.byGroup[approval.bcmKey]?.nodes[approval.nextNodeId]?.approved || null
      const next = right.byGroup[approval.bcmKey]?.nodes[approval.nextNodeId]?.approved || null
      if (JSON.stringify(previous) !== JSON.stringify(next)) {
        return `The F/T setting for ${approval.nextLabel || approval.nextNodeId} is approved for casting and cannot be changed.`
      }
    }
  }
  return ""
}

export function castingApprovalChanged(draft: CastingApprovalState | null | undefined, approved: CastingApprovalState | null | undefined) {
  return JSON.stringify(normalizeCastingApprovals(draft)) !== JSON.stringify(normalizeCastingApprovals(approved))
}

export function ftCastingPdfFilename(input: { project: string; packageName: string; bcmLabel: string; segment: string; revision: number }) {
  const part = (value: string) => String(value || "").trim().replace(/[^\w.+-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "unset"
  const revision = Math.max(0, Math.trunc(Number(input.revision) || 0))
  return `FT_Setting_${part(input.project)}_${part(input.packageName)}_${part(input.bcmLabel)}_${part(input.segment)}_Rev${String(revision).padStart(2, "0")}.pdf`
}

export function officialCastingPdf(records: CastingApproval[]) {
  return activeCastingApproval(records) || latestCastingApproval(records.filter((record) => record.status === "cancelled"))
}
