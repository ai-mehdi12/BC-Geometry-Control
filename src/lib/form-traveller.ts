/**
 * Practical form-traveller setting for the next segment joint.
 * Setting-out coordinates and submitted survey rows are read by the caller.
 * This module does not recalculate them.
 */
import { readReferences, type CastingReferences } from "./geometry/casting-reference"
import type { SettingOutNode } from "./setting-out"

export type FtTriple = { west: number | null; center: number | null; east: number | null }

export type FtSequenceNode = { id: string; label: string; station: number }

export type FtPredecessor = {
  existingId: string | null
  ambiguous: boolean
  candidateIds: string[]
}

export type FtDraft = {
  existingNodeId: string
  surveyRecordId: string
  /** Construction-stage row chosen for the future survey of this next joint. Empty until Apply. */
  surveyStageId: string
  surveyStageName: string
  siteZ: FtTriple
  siteY: FtTriple
  wetConcreteZ: FtTriple
}

export type FtRecord = {
  id: string
  projectId: string
  packageName: string
  bcmKey: string
  existingNodeId: string
  nextNodeId: string
  surveyRecordId: string
  stageName: string
  /** Stage approved for the future survey of this next joint. Independent of the existing joint's survey record. */
  surveyStageId: string
  surveyStageName: string
  surveyedOn: string
  settingOutZ: FtTriple
  settingOutY: FtTriple
  siteZ: FtTriple
  siteY: FtTriple
  wetConcreteZ: FtTriple
  targetZ: FtTriple
  targetY: FtTriple
  approvedAt: string
}

export type FtNodeState = {
  draft: FtDraft | null
  approved: FtRecord | null
}

export type FtGroup = {
  selectedNextId: string
  nodes: Record<string, FtNodeState>
}

export type FtState = {
  group: number
  byGroup: Record<string, FtGroup>
}

const PIER_NODE_M = 0.05
const CLOSURE_M = 0.5

export function emptyFtTriple(): FtTriple {
  return { west: null, center: null, east: null }
}

export function defaultFormTraveller(): FtState {
  return { group: 0, byGroup: {} }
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

export function ftSettingTargetZ(settingOutZ: number | null, siteMm: number | null, wetMm: number | null): number | null {
  if (settingOutZ == null || !Number.isFinite(settingOutZ)) return null
  if (siteMm == null || !Number.isFinite(siteMm)) return null
  if (wetMm == null || !Number.isFinite(wetMm)) return null
  return settingOutZ + (siteMm + wetMm) / 1000
}

export function ftSettingTargetY(settingOutY: number | null, siteMm: number | null): number | null {
  if (settingOutY == null || !Number.isFinite(settingOutY)) return null
  if (siteMm == null || !Number.isFinite(siteMm)) return null
  return settingOutY + siteMm / 1000
}

export function ftTargetTripleZ(settingOutZ: FtTriple, siteZ: FtTriple, wetZ: FtTriple): FtTriple {
  return {
    west: ftSettingTargetZ(settingOutZ.west, siteZ.west, wetZ.west),
    center: ftSettingTargetZ(settingOutZ.center, siteZ.center, wetZ.center),
    east: ftSettingTargetZ(settingOutZ.east, siteZ.east, wetZ.east),
  }
}

export function ftTargetTripleY(settingOutY: FtTriple, siteY: FtTriple): FtTriple {
  return {
    west: ftSettingTargetY(settingOutY.west, siteY.west),
    center: ftSettingTargetY(settingOutY.center, siteY.center),
    east: ftSettingTargetY(settingOutY.east, siteY.east),
  }
}

function finiteSide(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? value : null
}

/** Approved Setting Out global coordinates for West, Center, and East. */
export function ftSettingOutGlobal(node: SettingOutNode | undefined): { x: FtTriple; y: FtTriple; z: FtTriple } {
  const side = (name: keyof FtTriple): { x: number | null; y: number | null; z: number | null } => {
    const point = node?.global[name]
    return { x: finiteSide(point?.x), y: finiteSide(point?.y), z: finiteSide(point?.z) }
  }
  return {
    x: { west: side("west").x, center: side("center").x, east: side("east").x },
    y: { west: side("west").y, center: side("center").y, east: side("east").y },
    z: { west: side("west").z, center: side("center").z, east: side("east").z },
  }
}

/** On-screen global target X uses approved Setting Out global X without a stored site X correction. */
export function ftDisplayTargetGlobalX(globalX: FtTriple): FtTriple {
  return { west: globalX.west, center: globalX.center, east: globalX.east }
}

/**
 * On-screen global target Y adds the same millimetre site correction used for lateral Y targets.
 * Stored F/T records still keep setting-out local Y and target Y in the original lateral frame.
 */
export function ftDisplayTargetGlobalY(globalY: FtTriple, siteY: FtTriple): FtTriple {
  return ftTargetTripleY(globalY, siteY)
}

function triplesEqual(left: FtTriple, right: FtTriple) {
  return left.west === right.west && left.center === right.center && left.east === right.east
}

/**
 * A Segment node is self-referenced when its defined reference is that same node.
 * First nodes store that choice as their own id. A dependent assignment counts only when it points at itself.
 * The node label is not used.
 */
export function isSelfReferencedNode(references: CastingReferences | null | undefined, nodeId: string) {
  const id = String(nodeId || "").trim()
  if (!id) return false
  const stored = readReferences(references)
  if (stored.first.includes(id)) return true
  return stored.assign[id] === id
}

/**
 * The previous joint is the neighboring node toward the nearer pier on the same side of the span.
 * A pier joint, or a joint at the closure between two piers, has no single predecessor.
 */
export function cantileverPredecessor(nodes: FtSequenceNode[], piers: { station?: number }[], nextId: string): FtPredecessor {
  const chain = (nodes || []).filter((node) => node.id && Number.isFinite(node.station))
  const others = chain.filter((node) => node.id !== nextId).map((node) => node.id)
  const index = chain.findIndex((node) => node.id === nextId)
  if (index < 0) return { existingId: null, ambiguous: true, candidateIds: others }
  const station = chain[index].station
  const pierStations = (piers || []).map((pier) => Number(pier.station)).filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
  const neighbors = [chain[index - 1], chain[index + 1]].filter((node): node is FtSequenceNode => Boolean(node)).map((node) => node.id)
  if (pierStations.length < 2) return { existingId: null, ambiguous: true, candidateIds: neighbors.length ? neighbors : others }
  const nearest = pierStations.reduce((best, value) => (Math.abs(value - station) < Math.abs(best - station) ? value : best))
  if (Math.abs(nearest - station) <= PIER_NODE_M) {
    return { existingId: null, ambiguous: true, candidateIds: neighbors.length ? neighbors : others }
  }
  let left = pierStations[0]
  let right = pierStations[pierStations.length - 1]
  let bounded = false
  for (let cursor = 0; cursor < pierStations.length - 1; cursor++) {
    const low = Math.min(pierStations[cursor], pierStations[cursor + 1])
    const high = Math.max(pierStations[cursor], pierStations[cursor + 1])
    if (station >= low - 1e-6 && station <= high + 1e-6) {
      left = pierStations[cursor]
      right = pierStations[cursor + 1]
      bounded = true
      break
    }
  }
  const low = Math.min(left, right)
  const high = Math.max(left, right)
  const spanIds = chain
    .filter((node) => node.id !== nextId && node.station >= low - 1e-4 && node.station <= high + 1e-4)
    .map((node) => node.id)
  if (!bounded || Math.abs(station - (left + right) / 2) <= CLOSURE_M) {
    return { existingId: null, ambiguous: true, candidateIds: spanIds.length ? spanIds : others }
  }
  const pier = Math.abs(station - left) <= Math.abs(station - right) ? left : right
  const closer = [chain[index - 1], chain[index + 1]].filter(
    (node): node is FtSequenceNode => Boolean(node) && Math.abs(node.station - pier) < Math.abs(station - pier) - 1e-4,
  )
  if (closer.length !== 1) return { existingId: null, ambiguous: true, candidateIds: spanIds.length ? spanIds : others }
  return { existingId: closer[0].id, ambiguous: false, candidateIds: [closer[0].id] }
}

function submittedStamp(recordId: string | undefined) {
  const match = String(recordId || "").match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  return match ? match[0] : ""
}

export function ftSurveyChoiceLabel(
  record: { stageName?: string; surveyedOn?: string; recordId?: string },
  list: { stageName?: string; surveyedOn?: string; recordId?: string }[],
) {
  const name = String(record.stageName || "").trim() || "Submitted survey"
  const date = String(record.surveyedOn || "").trim()
  const sameDate = list.filter((item) => String(item.stageName || "").trim() === name && String(item.surveyedOn || "").trim() === date)
  const time = submittedStamp(record.recordId).slice(11, 19)
  const sameTime = sameDate.filter((item) => submittedStamp(item.recordId).slice(11, 19) === time)
  if (sameDate.length > 1 && time && sameTime.length < 2) return date ? `${name} — ${date} ${time}` : `${name} — ${time}`
  if (sameDate.length > 1 && record.recordId) return `${name} — ${record.recordId}`
  return date ? `${name} — ${date}` : name
}

function readDraft(value: unknown): FtDraft | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<FtDraft>
  return {
    existingNodeId: String(raw.existingNodeId || ""),
    surveyRecordId: String(raw.surveyRecordId || ""),
    surveyStageId: String(raw.surveyStageId || ""),
    surveyStageName: String(raw.surveyStageName || ""),
    siteZ: readTriple(raw.siteZ),
    siteY: readTriple(raw.siteY),
    wetConcreteZ: readTriple(raw.wetConcreteZ),
  }
}

function readRecord(value: unknown): FtRecord | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Partial<FtRecord>
  const nextNodeId = String(raw.nextNodeId || "").trim()
  const approvedAt = String(raw.approvedAt || "").trim()
  if (!nextNodeId || !approvedAt) return null
  return {
    id: String(raw.id || ""),
    projectId: String(raw.projectId || ""),
    packageName: String(raw.packageName || ""),
    bcmKey: String(raw.bcmKey || ""),
    existingNodeId: String(raw.existingNodeId || ""),
    nextNodeId,
    surveyRecordId: String(raw.surveyRecordId || ""),
    stageName: String(raw.stageName || ""),
    surveyStageId: String(raw.surveyStageId || ""),
    surveyStageName: String(raw.surveyStageName || ""),
    surveyedOn: String(raw.surveyedOn || ""),
    settingOutZ: readTriple(raw.settingOutZ),
    settingOutY: readTriple(raw.settingOutY),
    siteZ: readTriple(raw.siteZ),
    siteY: readTriple(raw.siteY),
    wetConcreteZ: readTriple(raw.wetConcreteZ),
    targetZ: readTriple(raw.targetZ),
    targetY: readTriple(raw.targetY),
    approvedAt,
  }
}

export function normalizeFormTraveller(value: unknown): FtState {
  if (!value || typeof value !== "object") return defaultFormTraveller()
  const raw = value as Partial<FtState>
  const byGroup: Record<string, FtGroup> = {}
  for (const [key, group] of Object.entries(raw.byGroup || {})) {
    const id = String(key || "").trim()
    if (!id || !group || typeof group !== "object") continue
    const nodes: Record<string, FtNodeState> = {}
    for (const [nodeId, node] of Object.entries((group as FtGroup).nodes || {})) {
      const storedId = String(nodeId || "").trim()
      if (!storedId || !node || typeof node !== "object") continue
      const draft = readDraft((node as FtNodeState).draft)
      const approved = readRecord((node as FtNodeState).approved)
      if (!draft && !approved) continue
      nodes[storedId] = { draft, approved }
    }
    byGroup[id] = { selectedNextId: String((group as FtGroup).selectedNextId || ""), nodes }
  }
  return { group: Number(raw.group) || 0, byGroup }
}

function draftSignature(draft: FtDraft | null) {
  if (!draft) return ""
  return JSON.stringify({
    existingNodeId: draft.existingNodeId,
    surveyRecordId: draft.surveyRecordId,
    surveyStageId: draft.surveyStageId,
    surveyStageName: draft.surveyStageName,
    siteZ: draft.siteZ,
    siteY: draft.siteY,
    wetConcreteZ: draft.wetConcreteZ,
  })
}

function approvedSignature(record: FtRecord | null) {
  if (!record) return ""
  return JSON.stringify({
    existingNodeId: record.existingNodeId,
    surveyRecordId: record.surveyRecordId,
    surveyStageId: record.surveyStageId,
    surveyStageName: record.surveyStageName,
    siteZ: record.siteZ,
    siteY: record.siteY,
    wetConcreteZ: record.wetConcreteZ,
  })
}

export function formTravellerChanged(draft: FtState | null | undefined, approved: FtState | null | undefined) {
  const left = normalizeFormTraveller(draft)
  const right = normalizeFormTraveller(approved)
  const keys = new Set([...Object.keys(left.byGroup), ...Object.keys(right.byGroup)])
  for (const key of keys) {
    const leftNodes = left.byGroup[key]?.nodes || {}
    const rightNodes = right.byGroup[key]?.nodes || {}
    const ids = new Set([...Object.keys(leftNodes), ...Object.keys(rightNodes)])
    for (const id of ids) {
      const pending = leftNodes[id]?.draft
      const saved = rightNodes[id]?.approved || null
      if (!pending && !leftNodes[id]?.approved && !saved) continue
      if (pending) {
        if (draftSignature(pending) !== approvedSignature(saved)) return true
      }
    }
  }
  return false
}

export function withFormTravellerGroup(state: FtState, groupIndex: number): FtState {
  return { ...normalizeFormTraveller(state), group: groupIndex }
}

export function writeFormTravellerDraft(state: FtState, bcmKey: string, nextNodeId: string, draft: FtDraft): FtState {
  const current = normalizeFormTraveller(state)
  const group = current.byGroup[bcmKey] || { selectedNextId: nextNodeId, nodes: {} }
  const node = group.nodes[nextNodeId] || { draft: null, approved: null }
  return {
    ...current,
    byGroup: {
      ...current.byGroup,
      [bcmKey]: {
        selectedNextId: nextNodeId,
        nodes: { ...group.nodes, [nextNodeId]: { ...node, draft } },
      },
    },
  }
}

export function selectFormTravellerNode(state: FtState, bcmKey: string, nextNodeId: string): FtState {
  const current = normalizeFormTraveller(state)
  const group = current.byGroup[bcmKey] || { selectedNextId: "", nodes: {} }
  return {
    ...current,
    byGroup: {
      ...current.byGroup,
      [bcmKey]: { ...group, selectedNextId: nextNodeId },
    },
  }
}

export function ftRecordNeedsReview(
  record: FtRecord | null,
  current: { existingNodeId: string; surveyRecordId: string; settingOutZ: FtTriple; settingOutY: FtTriple },
) {
  if (!record) return false
  return (
    record.existingNodeId !== current.existingNodeId ||
    record.surveyRecordId !== current.surveyRecordId ||
    !triplesEqual(record.settingOutZ, current.settingOutZ) ||
    !triplesEqual(record.settingOutY, current.settingOutY)
  )
}

export function approveFormTraveller(input: {
  state: FtState
  projectId: string
  packageName: string
  bcmKey: string
  nextNodeId: string
  nextLabel: string
  existingNodeId: string
  surveyRecordId: string
  stageName: string
  surveyStageId?: string
  surveyStageName?: string
  surveyedOn: string
  settingOutZ: FtTriple
  settingOutY: FtTriple
  siteZ: FtTriple
  siteY: FtTriple
  wetConcreteZ: FtTriple
  approvedAt?: string
  /** Initial reference node. Previous joint and survey fields are stored empty. */
  selfReferenced?: boolean
}): { ok: true; state: FtState; record: FtRecord } | { ok: false; message: string } {
  const nextNodeId = String(input.nextNodeId || "").trim()
  const selfReferenced = Boolean(input.selfReferenced)
  const existingNodeId = selfReferenced ? "" : String(input.existingNodeId || "").trim()
  const label = String(input.nextLabel || "").trim() || nextNodeId
  if (!nextNodeId) return { ok: false, message: "Select the next segment joint." }
  if (!selfReferenced) {
    if (!existingNodeId) return { ok: false, message: `No existing segment joint is available for ${label}.` }
    if (existingNodeId === nextNodeId) return { ok: false, message: "The existing joint and the next joint must be different nodes." }
    if (!String(input.surveyRecordId || "").trim()) {
      return { ok: false, message: "No submitted survey record is available for the existing segment joint." }
    }
  }
  const sides = ["west", "center", "east"] as const
  for (const side of sides) {
    for (const [name, triple] of [
      ["Site Adjustment Z", input.siteZ],
      ["Site Adjustment Y", input.siteY],
      ["F/T wet-concrete correction", input.wetConcreteZ],
    ] as const) {
      const value = triple[side]
      if (value != null && !Number.isFinite(value)) return { ok: false, message: `${name} for ${side} must be a finite number or blank.` }
    }
  }
  const approvedAt = input.approvedAt || new Date().toISOString()
  const record: FtRecord = {
    id: `${input.bcmKey}::${nextNodeId}::${approvedAt}`,
    projectId: String(input.projectId || ""),
    packageName: String(input.packageName || ""),
    bcmKey: input.bcmKey,
    existingNodeId,
    nextNodeId,
    surveyRecordId: selfReferenced ? "" : input.surveyRecordId,
    stageName: selfReferenced ? "" : String(input.stageName || ""),
    surveyStageId: String(input.surveyStageId || ""),
    surveyStageName: String(input.surveyStageName || ""),
    surveyedOn: selfReferenced ? "" : String(input.surveyedOn || ""),
    settingOutZ: readTriple(input.settingOutZ),
    settingOutY: readTriple(input.settingOutY),
    siteZ: readTriple(input.siteZ),
    siteY: readTriple(input.siteY),
    wetConcreteZ: readTriple(input.wetConcreteZ),
    targetZ: ftTargetTripleZ(readTriple(input.settingOutZ), readTriple(input.siteZ), readTriple(input.wetConcreteZ)),
    targetY: ftTargetTripleY(readTriple(input.settingOutY), readTriple(input.siteY)),
    approvedAt,
  }
  const current = normalizeFormTraveller(input.state)
  const group = current.byGroup[input.bcmKey] || { selectedNextId: nextNodeId, nodes: {} }
  return {
    ok: true,
    record,
    state: {
      ...current,
      byGroup: {
        ...current.byGroup,
        [input.bcmKey]: {
          selectedNextId: nextNodeId,
          nodes: { ...group.nodes, [nextNodeId]: { draft: null, approved: record } },
        },
      },
    },
  }
}
