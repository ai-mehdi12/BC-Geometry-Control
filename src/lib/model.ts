import {
  applyConstructionDeflection,
  constructionDeflectionChanged,
  defaultConstructionDeflection,
  normalizeConstructionDeflection,
} from "./construction-deflection"
import { applyControlLineState, controlLineChanged, defaultControlLine, normalizeControlLine } from "./control-line"
import { applySettingOutState, defaultSettingOut, normalizeSettingOut, settingOutChanged } from "./setting-out"
import { defaultSurveyState, normalizeSurveys, surveyChanged } from "./survey-submission"
import { defaultFormTraveller, formTravellerChanged, normalizeFormTraveller } from "./form-traveller"
import { normalizeBcBridgeApprovals, type BcBridgeApproval } from "./bc-bridge-approval"
import { normalizeBcmVisibility, type BcmVisibility } from "./bcm-visibility"
import { castingApprovalChanged, defaultCastingApprovals, normalizeCastingApprovals } from "./casting-approval"
import { type CastingReferences, readReferences, referenceAssignmentErrors, referencesEqual } from "./geometry/casting-reference"
import { bcmStorageKey, displayedFinalLabel, nodeStorageId } from "./geometry/method-b"
import { buildAlignment } from "./geometry/horizontal"
import { bcmFrame, layoutSegments, seedSegments } from "./geometry/segment"
import { layoutSpans } from "./geometry/span"
import { buildProfile } from "./geometry/vertical"
import { emptyInfo, straightExample } from "./samples"

export {
  applyConstructionDeflection,
  constructionDeflectionChanged,
  defaultConstructionDeflection,
  normalizeConstructionDeflection,
} from "./construction-deflection"
export type { ConstructionDeflectionState, DeflectionGroupData } from "./construction-deflection"
export type { ControlLineGroup, ControlLineState } from "./control-line"
export { withControlLineGroup } from "./control-line"
export type { SettingOutState } from "./setting-out"
export { approvedAdjustmentMm, settingOutChanged, withSettingOutAdjustment } from "./setting-out"

export const STORAGE_KEY = "bc-geometry-alignment-v2"
export const ACTIVE_KEY = "bc-geometry-active-v2"
export const ACTIVE_ID_KEY = "bc-geometry-active-id-v2"

export function projectStorageKey(projectName: string) {
  return `${STORAGE_KEY}::${projectName.trim() || "untitled"}`
}

export type HPoint = {
  x: number
  y: number
  r: number
  cx: number
  cy: number
  l1?: number
  l2?: number
  sweep?: number
}

export type VPoint = { station: number; level: number; lvc: number }
export type Pier = { name: string; span: number; km: number }
export type SegmentRow = { label: string; length: number }
export type SegmentGroup = {
  edited: boolean
  selected: number
  segments: SegmentRow[]
  /** Independently saved End Gap. null means this BCM has not approved its own gap. */
  endGap: number | null
  /** Custom final-node label. Empty means the generated `{last}+1` label. */
  finalLabel: string
  /** First nodes and reference assignments for this BCM. Empty keeps the local alignment normal. */
  references: CastingReferences
}

export type AppState = {
  projectId: string
  info: typeof emptyInfo
  horizontal: HPoint[]
  vertical: VPoint[]
  selectedH: number
  selectedV: number
  selectedPier: number
  showCircles: boolean
  importWarnings: string[]
  span: {
    offset: number
    dist: number
    ip1: number
    input: string
    piers: Pier[]
  }
  segment: {
    gapStart: number
    gapEnd: number
    group: number
    /** Set when a legacy project gap could not be treated as every BCM's own approved gap. */
    gapReview: string
    byGroup: Record<string, SegmentGroup>
  }
  constructionDeflection: import("./construction-deflection").ConstructionDeflectionState
  controlLine: import("./control-line").ControlLineState
  settingOut: import("./setting-out").SettingOutState
  surveys?: import("./survey-submission").SurveyState
  formTraveller?: import("./form-traveller").FtState
  castingApproval?: import("./casting-approval").CastingApprovalState
  bcBridgeApprovals?: BcBridgeApproval[]
  bcmVisibility?: BcmVisibility[]
  applied: { horizontal: HPoint[]; vertical: VPoint[] } | null
  applyNote: string
}

export function fmt(n: number | null | undefined, digits: number) {
  if (n == null || !Number.isFinite(n)) return ""
  const text = n.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

export function readNumber(value: string) {
  const text = String(value).trim().replace(/,/g, "")
  if (text === "" || text === "-" || text === "." || text === "-.") return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

export function boundsOf(points: Array<{ x?: number; y?: number } | null | undefined>, minSpan = 1) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    const x = p?.x
    const y = p?.y
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) continue
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  if (!Number.isFinite(minX)) return { minX: -10, maxX: 10, minY: -10, maxY: 10 }
  if (maxX - minX < minSpan) {
    const mid = (minX + maxX) / 2
    minX = mid - minSpan / 2
    maxX = mid + minSpan / 2
  }
  if (maxY - minY < minSpan) {
    const mid = (minY + maxY) / 2
    minY = mid - minSpan / 2
    maxY = mid + minSpan / 2
  }
  return { minX, minY, maxX, maxY }
}

export function defaultSpan() {
  return {
    offset: 0,
    dist: 0,
    ip1: 0,
    input: "span",
    piers: [
      { name: "P1", span: 40, km: 0 },
      { name: "P2", span: 0, km: 40 },
    ],
  }
}

export function defaultSegment() {
  return { gapStart: 0, gapEnd: 0, group: 0, gapReview: "", byGroup: {} as Record<string, SegmentGroup> }
}

function finiteGap(value: unknown): number | null {
  if (value == null || value === "") return null
  const gap = Number(value)
  return Number.isFinite(gap) ? gap : null
}

function readSegmentGroup(value: Partial<SegmentGroup> | undefined, endGap: number | null = null): SegmentGroup {
  return {
    edited: Boolean(value?.edited),
    selected: Number(value?.selected) || 0,
    segments: (value?.segments || []).map((segment) => ({
      label: segment?.label || "",
      length: Number(segment?.length) || 0,
    })),
    endGap,
    finalLabel: String(value?.finalLabel || "").trim(),
    references: readReferences(value?.references),
  }
}

/** Four-pier frame key. Matches `picture()` and does not use the dropdown index. */
export function bcmKeyForIndex(piers: Array<{ name?: string }>, index: number) {
  if (!piers.length || index < 0 || index >= piers.length) return null
  const frame = piers.slice(index, index + 4)
  if (!frame.length) return null
  return bcmStorageKey(String(frame[0]?.name || ""), String(frame[frame.length - 1]?.name || ""))
}

/**
 * Move index-keyed segment groups onto pier-name keys.
 * A legacy project End Gap is kept only for the BCM that was selected when it was saved.
 * It is not copied onto every other BCM.
 */
export function migrateSegmentStore(
  saved: { gapStart?: unknown; group?: unknown; byGroup?: Record<string, Partial<SegmentGroup>> } | undefined,
  piers: Array<{ name?: string }>,
) {
  const reviews: string[] = []
  const byGroup: Record<string, SegmentGroup> = {}
  const entries = Object.entries(saved?.byGroup || {})
  const anyOwned = entries.some(([, value]) => value != null && Object.prototype.hasOwnProperty.call(value, "endGap"))
  for (const [key, value] of entries) {
    const ownGap = finiteGap(value?.endGap)
    const group = readSegmentGroup(value, ownGap)
    let storageKey = key
    if (/^\d+$/.test(key)) {
      const mapped = bcmKeyForIndex(piers, Number(key))
      if (mapped) storageKey = mapped
      else reviews.push(`Segment group ${key} could not be matched to a pier pair and was kept under its original key.`)
    }
    if (byGroup[storageKey]) {
      reviews.push(`Saved segment group ${key} maps to the same BCM as another group (${storageKey.replace("::", "–")}). The extra record was kept under its original key for review.`)
      byGroup[key] = group
    } else {
      byGroup[storageKey] = group
    }
  }
  const legacyGap = finiteGap(saved?.gapStart) ?? 0
  let gapReview = ""
  if (!anyOwned && legacyGap !== 0) {
    const activeIndex = Number(saved?.group) || 0
    const owner = bcmKeyForIndex(piers, activeIndex) || String(activeIndex)
    const current = byGroup[owner]
    if (current) byGroup[owner] = { ...current, endGap: legacyGap }
    else byGroup[owner] = readSegmentGroup(undefined, legacyGap)
    const label = owner.includes("::") ? owner.replace("::", "–") : `group ${owner}`
    gapReview = `The previous project End Gap ${legacyGap} m was kept for ${label} only. Other BCM groups were not given that value.`
  }
  if (reviews.length) gapReview = [gapReview, ...reviews].filter(Boolean).join(" ")
  return { byGroup, gapReview }
}

export function freshState(): AppState {
  return {
    projectId: "",
    info: { ...emptyInfo },
    horizontal: straightExample.horizontal.map((p: HPoint) => ({ ...p })),
    vertical: straightExample.vertical.map((p: VPoint) => ({ ...p })),
    selectedH: 0,
    selectedV: 0,
    selectedPier: 0,
    showCircles: true,
    importWarnings: [],
    span: defaultSpan(),
    segment: defaultSegment(),
    constructionDeflection: defaultConstructionDeflection(),
    controlLine: defaultControlLine(),
    settingOut: defaultSettingOut(),
    surveys: defaultSurveyState(),
    formTraveller: defaultFormTraveller(),
    castingApproval: defaultCastingApprovals(),
    bcBridgeApprovals: [],
    bcmVisibility: [],
    applied: null,
    applyNote: "",
  }
}

export function applySaved(saved: any, state: AppState): AppState | null {
  if (!(saved?.horizontal?.length >= 2 && saved?.vertical?.length >= 2)) return null
  const next: AppState = {
    ...state,
    projectId: typeof saved.projectId === "string" ? saved.projectId : state.projectId || "",
    info: { ...emptyInfo, ...saved.info },
    horizontal: saved.horizontal,
    vertical: saved.vertical,
    showCircles: saved.showCircles !== false,
  }
  if (saved.span) {
    next.span = {
      ...defaultSpan(),
      ...saved.span,
      piers: Array.isArray(saved.span.piers)
        ? saved.span.piers.map((p: Pier) => ({ name: p.name || "", span: Number(p.span) || 0, km: Number(p.km) || 0 }))
        : defaultSpan().piers,
    }
  }
  if (saved.applied?.horizontal?.length >= 2 && saved.applied?.vertical?.length >= 2) next.applied = saved.applied
  if (saved.segment) {
    const migrated = migrateSegmentStore(saved.segment, next.span.piers)
    next.segment = {
      gapStart: Number(saved.segment.gapStart) || 0,
      gapEnd: Number(saved.segment.gapEnd) || 0,
      group: Number(saved.segment.group) || 0,
      gapReview: migrated.gapReview,
      byGroup: migrated.byGroup,
    }
  }
  next.constructionDeflection = saved.constructionDeflection
    ? normalizeConstructionDeflection(saved.constructionDeflection)
    : defaultConstructionDeflection()
  next.controlLine = saved.controlLine ? normalizeControlLine(saved.controlLine) : defaultControlLine()
  next.settingOut = saved.settingOut ? normalizeSettingOut(saved.settingOut) : defaultSettingOut()
  next.surveys = normalizeSurveys(saved.surveys)
  next.formTraveller = normalizeFormTraveller(saved.formTraveller)
  next.castingApproval = normalizeCastingApprovals(saved.castingApproval)
  next.bcBridgeApprovals = normalizeBcBridgeApprovals(saved.bcBridgeApprovals)
  next.bcmVisibility = normalizeBcmVisibility(saved.bcmVisibility)
  return next
}

export function loadStored() {
  try {
    const activeId = localStorage.getItem(ACTIVE_ID_KEY)
    if (activeId) {
      const saved = applySaved(JSON.parse(localStorage.getItem(projectStorageKey(`id:${activeId}`)) || "null"), freshState())
      if (saved) return saved
    }
  } catch {
    /* try the name key */
  }
  try {
    const active = localStorage.getItem(ACTIVE_KEY)
    if (active) {
      const saved = applySaved(JSON.parse(localStorage.getItem(projectStorageKey(active)) || "null"), freshState())
      if (saved) return saved
    }
  } catch {
    /* try the older single-project record */
  }
  try {
    const legacy = applySaved(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"), freshState())
    if (legacy) {
      persist(legacy)
      return legacy
    }
  } catch {
    /* fetch the shared project */
  }
  return null
}

export async function loadSharedSnapshot() {
  try {
    const response = await fetch("/api/project", { cache: "no-store", credentials: "include" })
    if (!response.ok) return null
    const body = await response.json()
    const state = applySaved(body.record, freshState())
    if (!state || typeof body.savedAt !== "string") return null
    return { state, savedAt: body.savedAt as string }
  } catch {
    return null
  }
}

export async function publishApproved(state: AppState) {
  try {
    const response = await fetch("/api/project", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(approvedPayload(state)),
      cache: "no-store",
    })
    const body = await response.json().catch(() => ({}))
    const serverMessage = typeof body.message === "string" && body.message.trim() ? body.message.trim() : ""
    if (!response.ok) {
      return {
        ok: false as const,
        message:
          serverMessage ||
          (response.status === 409
            ? "That project name is already saved."
            : "The project could not be saved to the server."),
      }
    }
    if (typeof body.savedAt !== "string") {
      return { ok: false as const, message: serverMessage || "The server did not confirm the save timestamp." }
    }
    return { ok: true as const, savedAt: body.savedAt as string }
  } catch {
    return { ok: false as const, message: "The project could not be saved to the server." }
  }
}

export async function saveBcmVisibility(action: "hide-bcm" | "restore-bcm", projectId: string, bcmKey: string, bcmLabel: string) {
  try {
    const response = await fetch("/api/project", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, projectId, bcmKey, bcmLabel }),
      cache: "no-store",
    })
    const body = await response.json().catch(() => ({}))
    const message = typeof body.message === "string" && body.message.trim() ? body.message.trim() : ""
    if (!response.ok) return { ok: false as const, message: message || "The BCM visibility could not be saved." }
    return { ok: true as const, visibility: normalizeBcmVisibility(body.visibility) }
  } catch {
    return { ok: false as const, message: "The BCM visibility could not be saved." }
  }
}

export async function listDownstreamScopes(): Promise<import("./bc-bridge-approval").DownstreamScope[]> {
  try {
    const response = await fetch("/api/project?bcBridge=1", { cache: "no-store", credentials: "include" })
    if (!response.ok) return []
    const body = await response.json()
    return Array.isArray(body.scopes) ? body.scopes : []
  } catch {
    return []
  }
}

export async function saveBcBridgeDecision(action: "approve-bc-bridge" | "revoke-bc-bridge", projectId: string, bcmKey: string, bcmLabel: string) {
  try {
    const response = await fetch("/api/project", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, projectId, bcmKey, bcmLabel }),
      cache: "no-store",
    })
    const body = await response.json().catch(() => ({}))
    const message = typeof body.message === "string" && body.message.trim() ? body.message.trim() : ""
    if (!response.ok) return { ok: false as const, message: message || "The BC Bridge approval could not be saved." }
    if (!body.record || typeof body.savedAt !== "string") {
      return { ok: false as const, message: message || "The server did not confirm the BC Bridge approval." }
    }
    return { ok: true as const, savedAt: body.savedAt as string, record: body.record }
  } catch {
    return { ok: false as const, message: "The BC Bridge approval could not be saved." }
  }
}

export async function listSharedProjects(): Promise<Array<{ id: string; name: string; packageName: string; createdAt: string; updatedAt: string }>> {
  try {
    const response = await fetch("/api/project?list=1", { cache: "no-store", credentials: "include" })
    if (!response.ok) return []
    const body = await response.json()
    return Array.isArray(body.projects) ? body.projects : []
  } catch {
    return []
  }
}

export async function projectSavedAt(id: string) {
  try {
    const response = await fetch(`/api/project?savedAt=1&id=${encodeURIComponent(id)}`, { cache: "no-store", credentials: "include" })
    if (!response.ok) return null
    const body = await response.json()
    return typeof body.savedAt === "string" && body.savedAt ? body.savedAt : null
  } catch {
    return null
  }
}

export async function openSharedProject(id: string) {
  try {
    const response = await fetch(`/api/project?id=${encodeURIComponent(id)}`, { cache: "no-store", credentials: "include" })
    if (!response.ok) return null
    const body = await response.json()
    const state = applySaved(body.record, freshState())
    if (!state || typeof body.savedAt !== "string") return null
    return { state, savedAt: body.savedAt as string }
  } catch {
    return null
  }
}

export async function createSharedProject(name: string, packageName: string) {
  try {
    const response = await fetch("/api/project", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", name, packageName }),
      cache: "no-store",
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) return { ok: false as const, message: String(body.message || "The project was not created.") }
    const state = applySaved(body.record, freshState())
    if (!state || typeof body.savedAt !== "string") return { ok: false as const, message: "The new project could not be opened." }
    return { ok: true as const, state, savedAt: body.savedAt as string }
  } catch {
    return { ok: false as const, message: "The new project could not be saved." }
  }
}

export async function loadProject() {
  const shared = await loadSharedSnapshot()
  if (shared) {
    persist(shared.state)
    return shared.state
  }
  const stored = loadStored()
  if (stored) return stored
  try {
    const response = await fetch("./data/project.json", { cache: "no-store" })
    if (response.ok) {
      const saved = applySaved(await response.json(), freshState())
      if (saved) {
        persist(saved)
        return saved
      }
    }
  } catch {
    /* straight example */
  }
  return freshState()
}

export function picture(state: AppState) {
  const geom = buildAlignment(state.horizontal)
  const profile = buildProfile(state.vertical)
  const appliedGeom = state.applied ? buildAlignment(state.applied.horizontal || []) : null
  const appliedProfile = state.applied ? buildProfile(state.applied.vertical || []) : null
  const spanLayout = layoutSpans({
    ...state.span,
    geom: state.applied ? appliedGeom : null,
    profile: state.applied ? appliedProfile : null,
  })
  const segmentGeom = state.applied ? appliedGeom : null
  const segmentProfile = state.applied ? appliedProfile : buildProfile([])
  const laid = layoutSpans({ ...state.span, geom: segmentGeom, profile: state.applied ? appliedProfile : null })
  const maxStart = laid.piers.length > 4 ? laid.piers.length - 4 : 0
  const groupIndex = state.segment.group > maxStart ? 0 : state.segment.group
  const frame = bcmFrame(laid.piers, groupIndex, state.segment.gapStart, state.segment.gapEnd)
  const indexKey = String(groupIndex || 0)
  const key = frame.piers.length
    ? bcmStorageKey(String(frame.piers[0].name || ""), String(frame.piers[frame.piers.length - 1].name || ""))
    : indexKey
  const stored = state.segment.byGroup[key] || state.segment.byGroup[indexKey]
  const group: SegmentGroup = {
    edited: Boolean(stored?.edited),
    selected: Number(stored?.selected) || 0,
    segments: (stored?.segments || []).map((segment) => ({ label: segment.label || "", length: Number(segment.length) || 0 })),
    endGap: finiteGap(stored?.endGap),
    finalLabel: String(stored?.finalLabel || "").trim(),
    references: readReferences(stored?.references),
  }
  const seeded = seedSegments(frame.piers, frame.gapStart, frame.gapEnd)
  const segments = group.edited ? group.segments : seeded
  const selected = Math.min(group.selected || 0, Math.max(0, segments.length - 1))
  const segmentLayout = layoutSegments({
    piers: frame.piers,
    gapStart: frame.gapStart,
    gapEnd: frame.gapEnd,
    segments,
    offset: Number(state.info.controlPointOffset) || 0,
    geom: segmentGeom,
    profile: state.applied ? appliedProfile : null,
  })
  return { geom, profile, appliedGeom, appliedProfile, spanLayout, laid, maxStart, groupIndex, frame, key, group, seeded, segments, selected, segmentLayout, segmentProfile }
}

export function approvedPayload(state: AppState) {
  const view = picture(state)
  return {
    projectId: state.projectId,
    info: state.info,
    horizontal: state.horizontal,
    vertical: state.vertical,
    showCircles: state.showCircles,
    span: {
      ...state.span,
      dist: view.spanLayout.dist,
      piers: view.spanLayout.piers.map((pier: Pier) => ({ name: pier.name, span: pier.span, km: pier.km })),
    },
    segment: state.segment,
    constructionDeflection: state.constructionDeflection,
    controlLine: state.controlLine,
    settingOut: state.settingOut,
    surveys: normalizeSurveys(state.surveys),
    formTraveller: normalizeFormTraveller(state.formTraveller),
    castingApproval: normalizeCastingApprovals(state.castingApproval),
    bcBridgeApprovals: normalizeBcBridgeApprovals(state.bcBridgeApprovals),
    bcmVisibility: normalizeBcmVisibility(state.bcmVisibility),
    applied: state.applied,
  }
}

export function persist(state: AppState) {
  const name = state.info.projectName.trim() || "untitled"
  const payload = JSON.stringify(approvedPayload(state))
  localStorage.setItem(ACTIVE_KEY, name)
  if (state.projectId) {
    localStorage.setItem(projectStorageKey(`id:${state.projectId}`), payload)
    localStorage.setItem(ACTIVE_ID_KEY, state.projectId)
  } else {
    localStorage.setItem(projectStorageKey(name), payload)
  }
}

export function projectHasUnsavedEdits(draft: AppState, approved: AppState) {
  return (
    infoChanged(draft, approved) ||
    alignmentChanged(draft, approved) ||
    spanChanged(draft, approved) ||
    segmentChanged(draft, approved) ||
    constructionDeflectionChanged(draft, approved) ||
    controlLineChanged(draft.controlLine, approved.controlLine) ||
    settingOutChanged(draft.settingOut, approved.settingOut) ||
    surveyChanged(draft.surveys, approved.surveys) ||
    formTravellerChanged(draft.formTraveller, approved.formTraveller) ||
    castingApprovalChanged(draft.castingApproval, approved.castingApproval)
  )
}

export function alignmentChanged(draft: AppState, saved: AppState) {
  if (draft.showCircles !== saved.showCircles) return true
  if (draft.horizontal.length !== saved.horizontal.length || draft.vertical.length !== saved.vertical.length) return true
  for (let i = 0; i < draft.horizontal.length; i++) {
    const a = draft.horizontal[i]
    const b = saved.horizontal[i]
    if (a.x !== b.x || a.y !== b.y || (a.r || 0) !== (b.r || 0) || (a.cx || 0) !== (b.cx || 0) || (a.cy || 0) !== (b.cy || 0) || (a.sweep || 0) !== (b.sweep || 0) || (a.l1 || 0) !== (b.l1 || 0) || (a.l2 || 0) !== (b.l2 || 0)) return true
  }
  for (let i = 0; i < draft.vertical.length; i++) {
    const a = draft.vertical[i]
    const b = saved.vertical[i]
    if (a.station !== b.station || a.level !== b.level || (a.lvc || 0) !== (b.lvc || 0)) return true
  }
  return false
}

export function spanChanged(draft: AppState, saved: AppState) {
  const a = draft.span
  const b = saved.span
  if (a.input !== b.input || a.offset !== b.offset || a.ip1 !== b.ip1 || a.dist !== b.dist || a.piers.length !== b.piers.length) return true
  for (let i = 0; i < a.piers.length; i++) {
    if (a.piers[i].name !== b.piers[i].name || a.piers[i].span !== b.piers[i].span || a.piers[i].km !== b.piers[i].km) return true
  }
  return false
}

export function alignmentProblems(state: AppState) {
  const problems: string[] = []
  if (state.horizontal.length < 2) problems.push("The horizontal alignment needs at least two points.")
  if (state.vertical.length < 2) problems.push("The vertical alignment needs at least two points.")
  state.horizontal.forEach((point, index) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) problems.push(`Horizontal point ${index + 1} needs a finite X and Y.`)
  })
  state.vertical.forEach((point, index) => {
    if (!Number.isFinite(point.station) || !Number.isFinite(point.level)) problems.push(`Vertical point ${index + 1} needs a finite station and level.`)
  })
  if (problems.length) return problems
  const geom = buildAlignment(state.horizontal)
  const profile = buildProfile(state.vertical)
  if (!(geom.length > 0)) problems.push("The horizontal alignment has no length.")
  if (!profile.samples?.length) problems.push("The vertical profile could not be calculated.")
  return problems
}

export function applyAlignment(draft: AppState, approved: AppState = draft) {
  const messages = alignmentProblems(draft)
  if (messages.length) return { ok: false as const, state: approved, messages }
  const horizontal = draft.horizontal.map((point) => ({ ...point }))
  const vertical = draft.vertical.map((point) => ({ ...point }))
  return {
    ok: true as const,
    messages: [] as string[],
    state: {
      ...approved,
      showCircles: draft.showCircles,
      horizontal,
      vertical,
      importWarnings: [] as string[],
      applyNote: "",
      applied: {
        horizontal: horizontal.map((point) => ({ ...point })),
        vertical: vertical.map((point) => ({ ...point })),
      },
    },
  }
}

export function spanProblems(state: AppState) {
  const problems: string[] = []
  if (!state.applied?.horizontal?.length) problems.push("Apply the alignment before applying the span.")
  if (state.span.piers.length < 2) problems.push("At least two piers are required.")
  if (!Number.isFinite(state.span.offset) || !Number.isFinite(state.span.ip1)) problems.push("Offset and IP1 kilometerage must be finite numbers.")
  if (state.span.input !== "km" && !Number.isFinite(state.span.dist)) problems.push("Distance to the first support must be a finite number.")
  state.span.piers.forEach((pier, index) => {
    const label = pier.name.trim() || `Pier ${index + 1}`
    if (!pier.name.trim()) problems.push(`${label} needs a name.`)
    if (state.span.input === "km") {
      if (!Number.isFinite(pier.km)) problems.push(`Kilometerage for ${label} must be a finite number.`)
    } else if (index < state.span.piers.length - 1 && !(pier.span >= 0)) {
      problems.push(`Span after ${label} must be zero or positive.`)
    }
  })
  return problems
}

export function applySpan(draft: AppState, approved: AppState = draft) {
  const candidate = { ...approved, span: { ...draft.span, piers: draft.span.piers.map((pier) => ({ ...pier })) } }
  const messages = spanProblems(candidate)
  if (messages.length) return { ok: false as const, state: approved, messages }
  const view = picture(candidate)
  const blocking = view.spanLayout.warnings.filter((warning: string) => warning.includes("negative"))
  if (blocking.length) return { ok: false as const, state: approved, messages: blocking }
  return {
    ok: true as const,
    messages: [] as string[],
    state: {
      ...approved,
      applyNote: "",
      span: {
        ...candidate.span,
        dist: view.spanLayout.dist,
        piers: view.spanLayout.piers.map((pier: Pier) => ({ name: pier.name, span: pier.span, km: pier.km })),
      },
    },
  }
}

export function infoChanged(draft: AppState, saved: AppState) {
  const a = draft.info
  const b = saved.info
  return a.projectName !== b.projectName || a.packageName !== b.packageName || a.description !== b.description || a.girderDepth !== b.girderDepth || a.controlPointOffset !== b.controlPointOffset || a.formSupport !== b.formSupport || a.epoxy !== b.epoxy
}

export function applyInfo(draft: AppState, approved: AppState = draft) {
  const name = draft.info.projectName.trim()
  const messages: string[] = []
  if (!name) messages.push("Enter a project name before Apply.")
  const numbers = [draft.info.girderDepth, draft.info.controlPointOffset, draft.info.formSupport, draft.info.epoxy]
  if (numbers.some((value) => !Number.isFinite(value))) messages.push("Casting constants must be finite numbers.")
  if (draft.info.girderDepth < 0 || draft.info.controlPointOffset < 0) messages.push("Girder depth and control point offset must be zero or positive.")
  const previous = approved.info.projectName.trim() || "untitled"
  if (!approved.projectId && name && name !== previous && localStorage.getItem(projectStorageKey(name))) {
    messages.push(`A saved project named ${name} already exists.`)
  }
  if (messages.length) return { ok: false as const, state: approved, messages }
  return {
    ok: true as const,
    messages,
    state: { ...approved, applyNote: "", info: { ...draft.info, projectName: name } },
  }
}

function sameGap(a: number | null | undefined, b: number | null | undefined) {
  return finiteGap(a) === finiteGap(b)
}

export function segmentChanged(draft: AppState, saved: AppState) {
  if (draft.segment.gapStart !== saved.segment.gapStart || draft.segment.gapEnd !== saved.segment.gapEnd || draft.segment.group !== saved.segment.group) return true
  const keys = new Set([...Object.keys(draft.segment.byGroup), ...Object.keys(saved.segment.byGroup)])
  for (const key of keys) {
    const a = draft.segment.byGroup[key]
    const b = saved.segment.byGroup[key]
    if (!a || !b || a.edited !== b.edited || a.segments.length !== b.segments.length) return true
    if (!sameGap(a?.endGap, b?.endGap) || String(a?.finalLabel || "").trim() !== String(b?.finalLabel || "").trim()) return true
    if (!referencesEqual(a?.references, b?.references)) return true
    if (a && b) {
      for (let i = 0; i < a.segments.length; i++) {
        if (a.segments[i].label !== b.segments[i].label || a.segments[i].length !== b.segments[i].length) return true
      }
    }
  }
  return false
}

export function applySegment(draft: AppState, approved: AppState = draft) {
  const messages: string[] = []
  if (!(draft.segment.gapStart >= 0) || !(draft.segment.gapEnd >= 0)) messages.push("Gaps must be zero or positive.")
  for (const [key, group] of Object.entries(draft.segment.byGroup)) {
    const labels = new Set<string>()
    group.segments.forEach((segment, index) => {
      const label = segment.label.trim()
      if (!label) messages.push(`Segment ${index + 1} needs a label.`)
      if (!(segment.length >= 0)) messages.push(`Length of ${segment.label || index + 1} must be zero or positive.`)
      if (label) labels.add(label)
    })
    if (group.endGap != null && !(group.endGap >= 0)) messages.push("End Gap must be zero or positive.")
    const finalLabel = String(group.finalLabel || "").trim()
    if (finalLabel && labels.has(finalLabel)) messages.push(`Final node label ${finalLabel} duplicates a segment label.`)
    if (group.segments.length) {
      const count = group.segments.length + 1
      const ids = Array.from({ length: count }, (_, index) => nodeStorageId(key, index, count))
      const nodeLabels = group.segments.map((segment) => segment.label)
      nodeLabels.push(displayedFinalLabel(group.segments[group.segments.length - 1]?.label || "", finalLabel))
      messages.push(...referenceAssignmentErrors(group.references, ids, nodeLabels))
    }
  }
  if (messages.length) return { ok: false as const, state: approved, messages }
  return {
    ok: true as const,
    messages,
    state: {
      ...approved,
      applyNote: "",
      segment: {
        ...draft.segment,
        gapReview: "",
        byGroup: Object.fromEntries(
          Object.entries(draft.segment.byGroup).map(([key, group]) => [
            key,
            {
              edited: Boolean(group.edited),
              selected: Number(group.selected) || 0,
              segments: group.segments.map((segment) => ({ label: segment.label, length: segment.length })),
              endGap: finiteGap(group.endGap),
              finalLabel: String(group.finalLabel || "").trim(),
              references: readReferences(group.references),
            },
          ]),
        ),
      },
    },
  }
}

export function applyProject(draft: AppState, approved: AppState = draft) {
  const info = applyInfo(draft, approved)
  if (!info.ok) return info
  const alignment = applyAlignment(draft, info.state)
  if (!alignment.ok) return alignment
  const span = applySpan(draft, alignment.state)
  if (!span.ok) return span
  const segment = applySegment(draft, span.state)
  if (!segment.ok) return segment
  const deflection = applyConstructionDeflection(draft, segment.state)
  if (!deflection.ok) return deflection
  const control = applyControlLine(draft, deflection.state)
  if (!control.ok) return control
  const setting = applySettingOut(draft, control.state)
  if (!setting.ok) return setting
  return {
    ok: true as const,
    messages: setting.messages,
    state: {
      ...setting.state,
      surveys: normalizeSurveys(draft.surveys ?? setting.state.surveys),
      formTraveller: normalizeFormTraveller(draft.formTraveller ?? setting.state.formTraveller),
      castingApproval: normalizeCastingApprovals(draft.castingApproval ?? setting.state.castingApproval),
      bcBridgeApprovals: normalizeBcBridgeApprovals(approved.bcBridgeApprovals),
      bcmVisibility: normalizeBcmVisibility(approved.bcmVisibility),
    },
  }
}

export function applySettingOut(draft: AppState, approved: AppState = draft) {
  const result = applySettingOutState(draft.settingOut || defaultSettingOut(), approved.settingOut)
  if (!result.ok) return { ok: false as const, state: approved, messages: result.messages }
  return { ok: true as const, messages: [] as string[], state: { ...approved, applyNote: "", settingOut: result.settingOut } }
}

export function applyControlLine(draft: AppState, approved: AppState = draft) {
  const result = applyControlLineState(draft.controlLine || defaultControlLine(), approved.controlLine)
  if (!result.ok) return { ok: false as const, state: approved, messages: result.messages }
  return { ok: true as const, messages: [] as string[], state: { ...approved, applyNote: "", controlLine: result.controlLine } }
}

export type SyncTab = "information" | "alignment" | "span" | "segment" | "deflection" | "control line" | "setting out" | "survey" | "form traveller" | "casting approval"

export function absorbApproved(draft: AppState, previous: AppState, incoming: AppState) {
  const held: SyncTab[] = []
  let next = { ...draft, applied: incoming.applied ? { horizontal: incoming.applied.horizontal.map((point) => ({ ...point })), vertical: incoming.applied.vertical.map((point) => ({ ...point })) } : null }
  if (infoChanged(draft, previous)) held.push("information")
  else next = { ...next, info: { ...incoming.info } }
  if (alignmentChanged(draft, previous)) held.push("alignment")
  else next = { ...next, horizontal: incoming.horizontal.map((point) => ({ ...point })), vertical: incoming.vertical.map((point) => ({ ...point })), showCircles: incoming.showCircles, importWarnings: [] }
  if (spanChanged(draft, previous)) held.push("span")
  else next = { ...next, span: { ...incoming.span, piers: incoming.span.piers.map((pier) => ({ ...pier })) } }
  if (segmentChanged(draft, previous)) held.push("segment")
  else next = { ...next, segment: { ...incoming.segment, byGroup: { ...incoming.segment.byGroup } } }
  if (constructionDeflectionChanged(draft, previous)) held.push("deflection")
  else next = { ...next, constructionDeflection: normalizeConstructionDeflection(incoming.constructionDeflection) }
  if (controlLineChanged(draft.controlLine, previous.controlLine)) held.push("control line")
  else next = { ...next, controlLine: normalizeControlLine(incoming.controlLine) }
  if (settingOutChanged(draft.settingOut, previous.settingOut)) held.push("setting out")
  else next = { ...next, settingOut: normalizeSettingOut(incoming.settingOut) }
  if (surveyChanged(draft.surveys, previous.surveys)) held.push("survey")
  else next = { ...next, surveys: normalizeSurveys(incoming.surveys) }
  if (formTravellerChanged(draft.formTraveller, previous.formTraveller)) held.push("form traveller")
  else next = { ...next, formTraveller: normalizeFormTraveller(incoming.formTraveller) }
  if (castingApprovalChanged(draft.castingApproval, previous.castingApproval)) held.push("casting approval")
  else next = { ...next, castingApproval: normalizeCastingApprovals(incoming.castingApproval) }
  next = { ...next, bcBridgeApprovals: normalizeBcBridgeApprovals(incoming.bcBridgeApprovals) }
  next = { ...next, bcmVisibility: normalizeBcmVisibility(incoming.bcmVisibility) }
  return { draft: next, held }
}

export function restoreUnapplied(draft: AppState, saved: AppState, tab: "information" | "alignment" | "span" | "segment") {
  if (tab === "alignment") {
    return {
      ...draft,
      horizontal: saved.horizontal.map((point) => ({ ...point })),
      vertical: saved.vertical.map((point) => ({ ...point })),
      showCircles: saved.showCircles,
      importWarnings: [] as string[],
      applyNote: "",
      applied: saved.applied
        ? {
            horizontal: saved.applied.horizontal.map((point) => ({ ...point })),
            vertical: saved.applied.vertical.map((point) => ({ ...point })),
          }
        : null,
    }
  }
  if (tab === "span") {
    return {
      ...draft,
      applyNote: "",
      span: { ...saved.span, piers: saved.span.piers.map((pier) => ({ ...pier })) },
    }
  }
  return draft
}

export { emptyInfo }
