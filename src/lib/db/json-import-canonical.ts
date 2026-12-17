import { createHash } from "node:crypto"
import { normalizeBcBridgeApprovals } from "../bc-bridge-approval"
import { normalizeBcmVisibility } from "../bcm-visibility"
import { normalizeCastingApprovals } from "../casting-approval"
import { normalizeFormTraveller } from "../form-traveller"
import { normalizeSurveys } from "../survey-submission"

export type ProjectRecordLike = Record<string, unknown>

function normalizeGroupedState(value: unknown) {
  const raw = value && typeof value === "object" ? (value as { group?: unknown; byGroup?: unknown }) : {}
  return {
    group: Number(raw.group) || 0,
    byGroup: raw.byGroup && typeof raw.byGroup === "object" ? raw.byGroup : {},
  }
}

/** Normalized project record shape for equality checks (matches approvedPayload semantics). */
export function canonicalizeProjectRecord(record: ProjectRecordLike) {
  return {
    projectId: String(record.projectId || "").trim(),
    info: record.info ?? {},
    horizontal: record.horizontal ?? [],
    vertical: record.vertical ?? [],
    showCircles: Boolean(record.showCircles),
    span: record.span ?? {},
    segment: record.segment ?? {},
    constructionDeflection: normalizeGroupedState(record.constructionDeflection),
    controlLine: normalizeGroupedState(record.controlLine),
    settingOut: normalizeGroupedState(record.settingOut),
    surveys: normalizeSurveys(record.surveys),
    formTraveller: normalizeFormTraveller(record.formTraveller),
    castingApproval: normalizeCastingApprovals(record.castingApproval),
    bcBridgeApprovals: normalizeBcBridgeApprovals(record.bcBridgeApprovals),
    bcmVisibility: normalizeBcmVisibility(record.bcmVisibility),
    applied: record.applied ?? null,
  }
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep)
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(value as object).sort()) {
      sorted[key] = sortDeep((value as Record<string, unknown>)[key])
    }
    return sorted
  }
  return value
}

export function canonicalProjectRecordJson(record: ProjectRecordLike) {
  return JSON.stringify(sortDeep(canonicalizeProjectRecord(record)))
}

/** Engineering and workflow fields only (excludes surveys) for server-side mutation guards. */
export function canonicalEngineeringRecordJson(record: ProjectRecordLike) {
  const canonical = canonicalizeProjectRecord(record)
  const { surveys: _surveys, ...engineering } = canonical
  return JSON.stringify(sortDeep(engineering))
}

export function canonicalProjectRecordSha256(record: ProjectRecordLike) {
  return createHash("sha256").update(canonicalProjectRecordJson(record)).digest("hex")
}