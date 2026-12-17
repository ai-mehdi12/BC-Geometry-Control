import { canCancelSurvey, canSubmitSurvey } from "./auth/permissions"
import type { UserRole } from "./auth/roles"
import { targetElevationM, type ErectionSurveyRecord, type ErectionTriple } from "./erection-sheet"
import type { SettingOutNode } from "./setting-out"

export const SEGMENT_SURVEY_STATUSES = ["Not Cast", "Ready", "Cast"] as const
export type SegmentSurveyStatus = (typeof SEGMENT_SURVEY_STATUSES)[number]

export const NOT_CAST_MESSAGE = "This segment is not approved for casting. Please complete F/T Setting Target approval first."
export const SURVEY_LOCKED_MESSAGE = "This survey has already been submitted."
export const SURVEY_CANCEL_NONE_MESSAGE = "This segment has no submitted survey to cancel."

export const SURVEY_SIDES = ["west", "center", "east"] as const
export type SurveySide = (typeof SURVEY_SIDES)[number]
export const SURVEY_FIELDS = ["x", "y", "z"] as const
export type SurveyField = (typeof SURVEY_FIELDS)[number]

export type SurveyPoint = { x: number | null; y: number | null; z: number | null }

export type SurveyGlobalTarget = { x: number | null; y: number | null }

/** Approved Setting Out global X/Y for West, Center, and East on the selected segment node. */
export function surveyTargetGlobalXY(node: SettingOutNode | undefined) {
  const from = (side: SurveySide): SurveyGlobalTarget => {
    const point = node?.global[side]
    const x = point?.x
    const y = point?.y
    return {
      x: x != null && Number.isFinite(x) ? x : null,
      y: y != null && Number.isFinite(y) ? y : null,
    }
  }
  return { west: from("west"), center: from("center"), east: from("east") }
}

/** Control-line millimetres for the Target Stage box, taken from that stage's Control Line row. */
export function targetStageControlLineMm(
  stages: { name: string; controlLineMm: number | null }[],
  stageName: string,
): number | null {
  const name = String(stageName || "").trim()
  if (!name) return null
  const row = stages.find((stage) => stage.name === name)
  if (!row || row.controlLineMm == null || !Number.isFinite(row.controlLineMm)) return null
  return row.controlLineMm
}

export function surveyTargetGlobalReady(node: SettingOutNode | undefined) {
  const targets = surveyTargetGlobalXY(node)
  return SURVEY_SIDES.every((side) => targets[side].x != null && targets[side].y != null)
}

export type SurveyDraft = {
  stageId: string
  west: SurveyPoint
  center: SurveyPoint
  east: SurveyPoint
  temperatureC: number | null
  surveyedOn: string
  checkedBy: string
  approvedBy: string
  reviewedBy: string
}

/** Values fixed when Submit Survey succeeds. Later control-line edits do not rewrite this snapshot. */
export type SurveySnapshot = SurveyDraft & {
  id: string
  projectId: string
  packageName: string
  bcmKey: string
  nodeId: string
  nodeLabel: string
  stageName: string
  /** Casting approval that fixed the stage. Empty on records submitted before that link existed. */
  castingApprovalId: string
  controlLineMm: number | null
  /** Camber-free elevation plus the approved BCM elevation adjustment, in metres. */
  baseElevation: number | null
  targetZ: ErectionTriple
  targetY: ErectionTriple
  /** Frozen Setting Out global X at submission. Older records omit this. */
  targetGlobalX?: ErectionTriple
  /** Frozen Setting Out global Y at submission. Older records omit this. */
  targetGlobalY?: ErectionTriple
  submittedAt: string
}

export type NodeSurvey = {
  nodeId: string
  draft: SurveyDraft | null
  approved: SurveySnapshot | null
  history: SurveySnapshot[]
}

export type SurveyGroup = {
  selectedId: string
  nodes: Record<string, NodeSurvey>
}

export type SurveyState = {
  group: number
  byGroup: Record<string, SurveyGroup>
}

function personName(value: unknown) {
  return String(value ?? "").trim()
}

function finite(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value)
  return value == null || value === "" || !Number.isFinite(n) ? null : n
}

function emptyPoint(): SurveyPoint {
  return { x: null, y: null, z: null }
}

function point(value: unknown): SurveyPoint {
  const raw = value as Partial<SurveyPoint> | null | undefined
  return { x: finite(raw?.x), y: finite(raw?.y), z: finite(raw?.z) }
}

function triple(value: unknown): ErectionTriple {
  const raw = value as Partial<ErectionTriple> | null | undefined
  return { center: finite(raw?.center), east: finite(raw?.east), west: finite(raw?.west) }
}

export function emptySurveyDraft(): SurveyDraft {
  return {
    stageId: "",
    west: emptyPoint(),
    center: emptyPoint(),
    east: emptyPoint(),
    temperatureC: null,
    surveyedOn: "",
    checkedBy: "",
    approvedBy: "",
    reviewedBy: "",
  }
}

function copyDraft(draft: SurveyDraft): SurveyDraft {
  return {
    stageId: draft.stageId,
    west: { ...draft.west },
    center: { ...draft.center },
    east: { ...draft.east },
    temperatureC: draft.temperatureC,
    surveyedOn: draft.surveyedOn,
    checkedBy: draft.checkedBy,
    approvedBy: draft.approvedBy,
    reviewedBy: draft.reviewedBy,
  }
}

function copySnapshot(snapshot: SurveySnapshot): SurveySnapshot {
  return {
    ...copyDraft(snapshot),
    id: snapshot.id,
    projectId: snapshot.projectId,
    packageName: snapshot.packageName,
    bcmKey: snapshot.bcmKey,
    nodeId: snapshot.nodeId,
    nodeLabel: snapshot.nodeLabel,
    stageName: snapshot.stageName,
    castingApprovalId: snapshot.castingApprovalId,
    controlLineMm: snapshot.controlLineMm,
    baseElevation: snapshot.baseElevation,
    targetZ: { ...snapshot.targetZ },
    targetY: { ...snapshot.targetY },
    targetGlobalX: snapshot.targetGlobalX ? { ...snapshot.targetGlobalX } : undefined,
    targetGlobalY: snapshot.targetGlobalY ? { ...snapshot.targetGlobalY } : undefined,
    submittedAt: snapshot.submittedAt,
  }
}

function uniqueRecordId(nodeId: string, stageId: string, submittedAt: string, taken: Set<string>) {
  const stem = `${nodeId}::${stageId || "stage"}::${submittedAt || "record"}`
  let id = stem
  let suffix = 2
  while (taken.has(id)) {
    id = `${stem}#${suffix}`
    suffix += 1
  }
  taken.add(id)
  return id
}

function draftFrom(value: unknown): SurveyDraft | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<SurveyDraft>
  return {
    stageId: String(raw.stageId || ""),
    west: point(raw.west),
    center: point(raw.center),
    east: point(raw.east),
    temperatureC: finite(raw.temperatureC),
    surveyedOn: String(raw.surveyedOn || ""),
    checkedBy: personName(raw.checkedBy),
    approvedBy: personName(raw.approvedBy),
    reviewedBy: personName(raw.reviewedBy),
  }
}

function snapshotFrom(value: unknown): SurveySnapshot | null {
  const draft = draftFrom(value)
  if (!draft || !value || typeof value !== "object") return null
  const raw = value as Partial<SurveySnapshot>
  if (!String(raw.submittedAt || "").trim() && !String(raw.stageName || "").trim()) return null
  return {
    ...draft,
    id: String(raw.id || "").trim(),
    projectId: String(raw.projectId || ""),
    packageName: String(raw.packageName || ""),
    bcmKey: String(raw.bcmKey || ""),
    nodeId: String(raw.nodeId || ""),
    nodeLabel: String(raw.nodeLabel || ""),
    stageName: String(raw.stageName || ""),
    castingApprovalId: String(raw.castingApprovalId || ""),
    controlLineMm: finite(raw.controlLineMm),
    baseElevation: finite(raw.baseElevation),
    targetZ: triple(raw.targetZ),
    targetY: triple(raw.targetY),
    targetGlobalX: raw.targetGlobalX ? triple(raw.targetGlobalX) : undefined,
    targetGlobalY: raw.targetGlobalY ? triple(raw.targetGlobalY) : undefined,
    submittedAt: String(raw.submittedAt || ""),
  }
}

function identifySnapshot(snapshot: SurveySnapshot, nodeId: string, bcmKey: string, taken: Set<string>): SurveySnapshot {
  const id = snapshot.id && !taken.has(snapshot.id)
    ? snapshot.id
    : uniqueRecordId(snapshot.nodeId || nodeId, snapshot.stageId, snapshot.submittedAt, taken)
  taken.add(id)
  return {
    ...snapshot,
    id,
    nodeId: snapshot.nodeId || nodeId,
    bcmKey: snapshot.bcmKey || bcmKey,
  }
}

export function defaultSurveyState(): SurveyState {
  return { group: 0, byGroup: {} }
}

function readSurveys(saved: unknown): SurveyState {
  if (!saved || typeof saved !== "object") return defaultSurveyState()
  const raw = saved as Partial<SurveyState>
  const byGroup: Record<string, SurveyGroup> = {}
  for (const [key, group] of Object.entries(raw.byGroup || {})) {
    const nodes: Record<string, NodeSurvey> = {}
    const source = group?.nodes || {}
    for (const [nodeId, node] of Object.entries(source)) {
      const id = String(node?.nodeId || nodeId || "").trim()
      if (!id) continue
      const taken = new Set<string>()
      const history = (Array.isArray(node?.history) ? node.history.map(snapshotFrom).filter((item): item is SurveySnapshot => Boolean(item)) : [])
        .map((snapshot) => identifySnapshot(snapshot, id, key, taken))
      const approvedRaw = snapshotFrom(node?.approved)
      nodes[id] = {
        nodeId: id,
        draft: draftFrom(node?.draft),
        approved: approvedRaw ? identifySnapshot(approvedRaw, id, key, taken) : null,
        history,
      }
    }
    byGroup[key] = { selectedId: String(group?.selectedId || ""), nodes }
  }
  return { group: Number(raw.group) || 0, byGroup }
}

export type SurveyRecordReview = {
  bcmKey: string
  nodeId: string
  nodeLabel: string
  reason: string
  records: { id: string; submittedAt: string; surveyedOn: string; stageName: string }[]
}

function submittedInstant(snapshot: SurveySnapshot) {
  const text = snapshot.submittedAt.trim()
  if (!text) return null
  const time = Date.parse(text)
  return Number.isFinite(time) ? time : null
}

function reviewOf(bcmKey: string, nodeId: string, snapshots: SurveySnapshot[], reason: string): SurveyRecordReview {
  return {
    bcmKey,
    nodeId,
    nodeLabel: snapshots.find((item) => item.nodeLabel.trim())?.nodeLabel || nodeId,
    reason,
    records: snapshots.map((item) => ({
      id: item.id,
      submittedAt: item.submittedAt,
      surveyedOn: item.surveyedOn,
      stageName: item.stageName,
    })),
  }
}

/** Keep the newest submission timestamp. Equal or missing timestamps are reported and left unchanged. */
export function collapseNodeSurvey(node: NodeSurvey, bcmKey: string): { node: NodeSurvey; review: SurveyRecordReview | null } {
  const snapshots = [...node.history, ...(node.approved ? [node.approved] : [])]
  if (snapshots.length <= 1) {
    return {
      node: { nodeId: node.nodeId, draft: node.draft, history: [], approved: snapshots[0] ? copySnapshot(snapshots[0]) : null },
      review: null,
    }
  }
  const times = snapshots.map(submittedInstant)
  if (times.some((time) => time == null)) {
    return { node, review: reviewOf(bcmKey, node.nodeId, snapshots, "A survey record is missing a submission timestamp.") }
  }
  if (new Set(times).size !== times.length) {
    return { node, review: reviewOf(bcmKey, node.nodeId, snapshots, "More than one survey record shares the same submission timestamp.") }
  }
  let latest = snapshots[0]
  let latestTime = times[0] as number
  snapshots.forEach((snapshot, index) => {
    const time = times[index] as number
    if (time > latestTime) {
      latest = snapshot
      latestTime = time
    }
  })
  return {
    node: { nodeId: node.nodeId, draft: node.draft, history: [], approved: copySnapshot(latest) },
    review: null,
  }
}

export function collapseSurveyRecords(state: SurveyState): { surveys: SurveyState; review: SurveyRecordReview[] } {
  const review: SurveyRecordReview[] = []
  const byGroup: Record<string, SurveyGroup> = {}
  for (const [bcmKey, group] of Object.entries(state.byGroup)) {
    const nodes: Record<string, NodeSurvey> = {}
    for (const [nodeId, node] of Object.entries(group.nodes)) {
      const collapsed = collapseNodeSurvey(node, bcmKey)
      nodes[nodeId] = collapsed.node
      if (collapsed.review) review.push(collapsed.review)
    }
    byGroup[bcmKey] = { selectedId: group.selectedId, nodes }
  }
  return { surveys: { group: state.group, byGroup }, review }
}

export function reviewSurveyRecords(saved: unknown) {
  return collapseSurveyRecords(readSurveys(saved))
}

export function normalizeSurveys(saved: unknown): SurveyState {
  return reviewSurveyRecords(saved).surveys
}

/** Cast when a survey has been submitted. Ready when the joint is approved for casting and no survey has been submitted. Otherwise Not Cast. */
export function segmentSurveyStatus(record: NodeSurvey | undefined, castingApproved: boolean): SegmentSurveyStatus {
  if (record?.approved) return "Cast"
  if (castingApproved) return "Ready"
  return "Not Cast"
}

/** Local calendar day for a survey submission. An explicit timestamp uses that instant; otherwise the day is now. */
export function surveySubmissionDay(submittedAt?: string) {
  const parsed = submittedAt ? Date.parse(submittedAt) : Date.now()
  const instant = new Date(Number.isFinite(parsed) ? parsed : Date.now())
  const month = String(instant.getMonth() + 1).padStart(2, "0")
  const day = String(instant.getDate()).padStart(2, "0")
  return `${instant.getFullYear()}-${month}-${day}`
}

/** Survey Date stored on the submitted record. Not Cast and Ready have none. */
export function segmentSurveyDate(record: NodeSurvey | undefined, status: SegmentSurveyStatus) {
  if (status !== "Cast") return ""
  return String(record?.approved?.surveyedOn || "").trim()
}

export function editorDraft(record: NodeSurvey | undefined): SurveyDraft {
  if (record?.draft) return copyDraft(record.draft)
  if (record?.approved) return copyDraft(record.approved)
  return emptySurveyDraft()
}

/** A submitted record is shown as stored. Draft edits are used only after that record is cancelled. */
export function displayedSurvey(record: NodeSurvey | undefined): SurveyDraft {
  if (record?.approved) return copyDraft(record.approved)
  return editorDraft(record)
}

export function surveyChanged(draft: SurveyState | null | undefined, approved: SurveyState | null | undefined) {
  const left = normalizeSurveys(draft)
  const right = normalizeSurveys(approved)
  const keys = new Set([...Object.keys(left.byGroup), ...Object.keys(right.byGroup)])
  for (const key of keys) {
    const a = left.byGroup[key]?.nodes || {}
    const b = right.byGroup[key]?.nodes || {}
    if (JSON.stringify(a) !== JSON.stringify(b)) return true
  }
  return false
}

function groupOf(state: SurveyState, bcmKey: string): SurveyGroup {
  return state.byGroup[bcmKey] || { selectedId: "", nodes: {} }
}

export function withSurveyGroup(state: SurveyState | undefined, bcmKey: string, groupIndex: number, selectedId: string): SurveyState {
  const next = normalizeSurveys(state)
  const group = groupOf(next, bcmKey)
  return {
    group: groupIndex,
    byGroup: { ...next.byGroup, [bcmKey]: { ...group, selectedId } },
  }
}

export function writeSurveyDraft(state: SurveyState | undefined, bcmKey: string, nodeId: string, draft: SurveyDraft): SurveyState {
  const next = normalizeSurveys(state)
  const group = groupOf(next, bcmKey)
  const current = group.nodes[nodeId]
  const record: NodeSurvey = {
    nodeId,
    draft: copyDraft(draft),
    approved: current?.approved ? copySnapshot(current.approved) : null,
    history: (current?.history || []).map(copySnapshot),
  }
  return {
    ...next,
    byGroup: {
      ...next.byGroup,
      [bcmKey]: {
        selectedId: nodeId,
        nodes: { ...group.nodes, [nodeId]: record },
      },
    },
  }
}

function parseCell(value: string): number | null | undefined {
  const text = String(value ?? "").trim().replace(/,/g, "")
  if (text === "") return null
  if (text === "-" || text === "." || text === "-.") return undefined
  const n = Number(text)
  return Number.isFinite(n) ? n : undefined
}

/** Paste a tab-separated Excel block into West/Center/East X/Y/Z. Blank cells stay missing. Labels are ignored. */
export function pasteSurveyCoordinates(draft: SurveyDraft, startSide: SurveySide, startField: SurveyField, grid: string[][]): SurveyDraft {
  let rows = grid.map((row) => row.map((cell) => String(cell ?? "")))
  if (rows.length && rows[0].some((cell) => /^(cp|x \(m\)|y \(m\)|z \(m\))$/i.test(cell.trim()))) rows = rows.slice(1)
  if (rows.some((row) => /^(west|center|east|a|b|c)$/i.test(String(row[0] || "").trim()))) rows = rows.map((row) => row.slice(1))
  const next = copyDraft(draft)
  const side0 = SURVEY_SIDES.indexOf(startSide)
  const field0 = SURVEY_FIELDS.indexOf(startField)
  rows.forEach((row, rowIndex) => {
    const side = SURVEY_SIDES[side0 + rowIndex]
    if (!side) return
    row.forEach((cell, columnIndex) => {
      const field = SURVEY_FIELDS[field0 + columnIndex]
      if (!field) return
      const value = parseCell(cell)
      if (value === undefined) return
      next[side][field] = value
    })
  })
  return next
}

export type SurveyCancellationContext = {
  bcmKey: string
  nodeId: string
  projectId?: string
  packageName?: string
}

export function surveySubmitAuthorized(role?: UserRole | null): { ok: true } | { ok: false; message: string } {
  if (role && !canSubmitSurvey(role)) return { ok: false, message: "Your role cannot submit survey measurements." }
  return { ok: true }
}

/** Survey cancellation stays limited to Supervisor and Surveyor accounts. */
export function surveyCancellationAuthorized(
  _context: SurveyCancellationContext,
  role?: UserRole | null,
): { ok: true } | { ok: false; message: string } {
  if (role && !canCancelSurvey(role)) return { ok: false, message: "Your role cannot cancel submitted surveys." }
  return { ok: true }
}

/**
 * Removes the active submitted survey for one segment node.
 * The last measurement values return to an editable draft. The submitted record is not kept for a later approval.
 */
export function cancelNodeSurvey(input: {
  surveys: SurveyState | undefined
  bcmKey: string
  nodeId: string
  nodeLabel?: string
  projectId?: string
  packageName?: string
  role?: UserRole | null
}): { ok: true; surveys: SurveyState; message: string } | { ok: false; message: string } {
  const id = String(input.nodeId || "").trim()
  const label = String(input.nodeLabel || "").trim() || id
  if (!id) return { ok: false, message: "Select a segment node." }
  const auth = surveyCancellationAuthorized(
    {
      bcmKey: input.bcmKey,
      nodeId: id,
      projectId: input.projectId,
      packageName: input.packageName,
    },
    input.role,
  )
  if (!auth.ok) return { ok: false, message: auth.message }
  const state = normalizeSurveys(input.surveys)
  const group = groupOf(state, input.bcmKey)
  const existing = group.nodes[id]
  if (!existing?.approved) return { ok: false, message: SURVEY_CANCEL_NONE_MESSAGE }
  const draft = copyDraft(existing.approved)
  const record: NodeSurvey = { nodeId: id, draft, approved: null, history: [] }
  return {
    ok: true,
    message: `Survey cancelled for ${label}.`,
    surveys: {
      ...state,
      byGroup: {
        ...state.byGroup,
        [input.bcmKey]: {
          selectedId: id,
          nodes: { ...group.nodes, [id]: record },
        },
      },
    },
  }
}

/** Cancel the submitted survey for each joint whose casting approval was just cancelled. Joints with no survey are left unchanged. */
export function cancelSurveysForNodes(
  surveys: SurveyState | undefined,
  nodes: { bcmKey: string; nodeId: string; nodeLabel?: string }[],
  role?: UserRole | null,
): SurveyState {
  let current = normalizeSurveys(surveys)
  for (const node of nodes) {
    const cancelled = cancelNodeSurvey({
      surveys: current,
      bcmKey: node.bcmKey,
      nodeId: node.nodeId,
      nodeLabel: node.nodeLabel,
      role,
    })
    if (cancelled.ok) current = cancelled.surveys
  }
  return current
}

export function submitNodeSurvey(input: {
  surveys: SurveyState | undefined
  bcmKey: string
  nodeId: string
  nodeLabel: string
  stageName: string
  controlLineMm: number | null
  settingOutZ: ErectionTriple
  settingOutY: ErectionTriple
  targetGlobalX?: ErectionTriple
  targetGlobalY?: ErectionTriple
  /** Camber-free base. When supplied, every side uses this elevation plus the control line. */
  baseElevation?: number | null
  projectId?: string
  packageName?: string
  castingApprovalId?: string
  submittedAt?: string
  role?: UserRole | null
}): { ok: true; surveys: SurveyState; message: string } | { ok: false; message: string } {
  const id = String(input.nodeId || "").trim()
  const label = String(input.nodeLabel || "").trim() || id
  if (!id) return { ok: false, message: "Select a segment node." }
  const submitAuth = surveySubmitAuthorized(input.role)
  if (!submitAuth.ok) return submitAuth
  const state = normalizeSurveys(input.surveys)
  const group = groupOf(state, input.bcmKey)
  const existing = group.nodes[id]
  if (existing?.approved || existing?.history.length) return { ok: false, message: SURVEY_LOCKED_MESSAGE }
  const draft = editorDraft(existing)
  if (!draft.stageId.trim() || !String(input.stageName || "").trim()) return { ok: false, message: "Select a construction stage for this node." }
  if (input.controlLineMm == null || !Number.isFinite(input.controlLineMm)) {
    return { ok: false, message: `No approved control line is available for ${label} at ${input.stageName}.` }
  }
  const explicitBase = input.baseElevation !== undefined
  const baseElevation = explicitBase ? finite(input.baseElevation) : null
  if (explicitBase && baseElevation == null) return { ok: false, message: `No camber-free base elevation is available for ${label}.` }
  const targetZ: ErectionTriple = explicitBase
    ? {
        center: targetElevationM(baseElevation, input.controlLineMm),
        east: targetElevationM(baseElevation, input.controlLineMm),
        west: targetElevationM(baseElevation, input.controlLineMm),
      }
    : {
        center: targetElevationM(input.settingOutZ.center, input.controlLineMm),
        east: targetElevationM(input.settingOutZ.east, input.controlLineMm),
        west: targetElevationM(input.settingOutZ.west, input.controlLineMm),
      }
  if (targetZ.center == null || targetZ.east == null || targetZ.west == null) {
    return { ok: false, message: `Target Z cannot be calculated for ${label}.` }
  }
  const targetY: ErectionTriple = {
    center: finite(input.settingOutY.center),
    east: finite(input.settingOutY.east),
    west: finite(input.settingOutY.west),
  }
  if (targetY.center == null || targetY.east == null || targetY.west == null) {
    return { ok: false, message: `Target local Y is not available for ${label}. Assign an approved First reference before submitting.` }
  }
  const submittedAt = input.submittedAt || new Date().toISOString()
  const surveyedOn = surveySubmissionDay(submittedAt)
  const taken = new Set<string>()
  const snapshot: SurveySnapshot = {
    ...copyDraft(draft),
    surveyedOn,
    checkedBy: personName(draft.checkedBy),
    approvedBy: personName(draft.approvedBy),
    reviewedBy: personName(draft.reviewedBy),
    id: uniqueRecordId(id, draft.stageId, submittedAt, taken),
    projectId: String(input.projectId || ""),
    packageName: String(input.packageName || ""),
    bcmKey: input.bcmKey,
    nodeId: id,
    nodeLabel: label,
    stageName: input.stageName,
    castingApprovalId: String(input.castingApprovalId || ""),
    controlLineMm: input.controlLineMm,
    baseElevation,
    targetZ,
    targetY,
    targetGlobalX: input.targetGlobalX
      ? {
          west: finite(input.targetGlobalX.west),
          center: finite(input.targetGlobalX.center),
          east: finite(input.targetGlobalX.east),
        }
      : undefined,
    targetGlobalY: input.targetGlobalY
      ? {
          west: finite(input.targetGlobalY.west),
          center: finite(input.targetGlobalY.center),
          east: finite(input.targetGlobalY.east),
        }
      : undefined,
    submittedAt,
  }
  const record: NodeSurvey = { nodeId: id, draft: copyDraft(draft), approved: snapshot, history: [] }
  return {
    ok: true,
    message: `Survey submitted for ${label}.`,
    surveys: {
      ...state,
      byGroup: {
        ...state.byGroup,
        [input.bcmKey]: { selectedId: id, nodes: { ...group.nodes, [id]: record } },
      },
    },
  }
}

/** Full submitted snapshot for one erection record id. Drafts are omitted. */
export function surveySnapshotForRecord(surveys: SurveyState | undefined, bcmKey: string, recordId: string): SurveySnapshot | null {
  const id = String(recordId || "").trim()
  if (!id) return null
  const group = normalizeSurveys(surveys).byGroup[bcmKey]
  if (!group) return null
  for (const node of Object.values(group.nodes)) {
    const candidates = [...(node.history || []), ...(node.approved ? [node.approved] : [])]
    const match = candidates.find((snapshot) => snapshot.id === id)
    if (match) return match
  }
  return null
}

export function surveyGlobalFromSnapshot(snapshot: SurveySnapshot | null | undefined): {
  x: ErectionTriple
  y: ErectionTriple
  z: ErectionTriple
} {
  const side = (name: SurveySide) => {
    const point = snapshot?.[name]
    const x = point?.x
    const y = point?.y
    const z = point?.z
    return {
      x: x != null && Number.isFinite(x) ? x : null,
      y: y != null && Number.isFinite(y) ? y : null,
      z: z != null && Number.isFinite(z) ? z : null,
    }
  }
  return {
    x: { west: side("west").x, center: side("center").x, east: side("east").x },
    y: { west: side("west").y, center: side("center").y, east: side("east").y },
    z: { west: side("west").z, center: side("center").z, east: side("east").z },
  }
}

function toErectionRecord(nodeId: string, approved: SurveySnapshot): ErectionSurveyRecord {
  const measured = (pointValue: SurveyPoint) => ({ verticalZ: pointValue.z, lateralY: pointValue.y })
  return {
    recordId: approved.id,
    nodeId,
    stageId: approved.stageId,
    stageName: approved.stageName,
    controlLineMm: approved.controlLineMm,
    baseElevation: approved.baseElevation,
    center: measured(approved.center),
    east: measured(approved.east),
    west: measured(approved.west),
    temperatureC: approved.temperatureC,
    surveyedOn: approved.surveyedOn,
    targetZ: { ...approved.targetZ },
    targetY: { ...approved.targetY },
    targetGlobalX: approved.targetGlobalX ? { ...approved.targetGlobalX } : undefined,
    targetGlobalY: approved.targetGlobalY ? { ...approved.targetGlobalY } : undefined,
    surveyX: {
      west: finite(approved.west.x),
      center: finite(approved.center.x),
      east: finite(approved.east.x),
    },
    surveyY: {
      west: finite(approved.west.y),
      center: finite(approved.center.y),
      east: finite(approved.east.y),
    },
    surveyZ: {
      west: finite(approved.west.z),
      center: finite(approved.center.z),
      east: finite(approved.east.z),
    },
  }
}

/** The newest submitted survey for one joint. Equal or missing timestamps keep the last stored record. */
export function latestNodeErectionRecord(
  surveys: SurveyState | undefined,
  bcmKey: string,
  nodeId: string,
): ErectionSurveyRecord | null {
  const id = String(nodeId || "").trim()
  if (!id) return null
  const node = normalizeSurveys(surveys).byGroup[bcmKey]?.nodes[id]
  if (!node) return null
  const snapshots = [...node.history, ...(node.approved ? [node.approved] : [])]
  if (!snapshots.length) return null
  let best = snapshots[snapshots.length - 1]
  let bestTime = Date.parse(best.submittedAt)
  for (const item of snapshots) {
    const time = Date.parse(item.submittedAt)
    if (!Number.isFinite(time)) continue
    if (!Number.isFinite(bestTime) || time >= bestTime) {
      best = item
      bestTime = time
    }
  }
  return toErectionRecord(id, best)
}

/** The one saved survey for each node. A node still awaiting review keeps every unresolved record. Drafts stay off the sheet. */
export function erectionRecords(surveys: SurveyState | undefined, bcmKey: string): ErectionSurveyRecord[] {
  const group = normalizeSurveys(surveys).byGroup[bcmKey]
  if (!group) return []
  return Object.values(group.nodes).flatMap((node) => {
    const snapshots = node.history.length ? [...node.history, ...(node.approved ? [node.approved] : [])] : node.approved ? [node.approved] : []
    return snapshots.map((snapshot) => toErectionRecord(node.nodeId, snapshot))
  })
}

/** One submitted record per node. A missing choice keeps the latest submission. */
export function chosenErectionRecords(records: ErectionSurveyRecord[], selectedIds: Record<string, string | undefined> = {}): ErectionSurveyRecord[] {
  const groups = new Map<string, ErectionSurveyRecord[]>()
  for (const record of records) {
    const id = String(record.nodeId || "").trim()
    if (!id) continue
    const list = groups.get(id) || []
    list.push(record)
    groups.set(id, list)
  }
  return [...groups.values()].map((list) => {
    const wanted = selectedIds[list[0].nodeId]
    return list.find((record) => wanted && record.recordId === wanted) || list[list.length - 1]
  })
}
