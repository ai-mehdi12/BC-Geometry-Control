import { reconcileCamber, type ControlLineGroup } from "./control-line"
import { leftNormal, readReferences, type CastingReferences } from "./geometry/casting-reference"
import { alignmentTangent } from "./geometry/span"

export const SETTING_OUT_UNSAVED_MESSAGE = "Click Apply before exporting. The elevation adjustment on this BCM has not been approved."
export const SETTING_OUT_EMPTY_MESSAGE = "Apply the alignment before exporting setting-out coordinates."

export type SettingOutGroup = { adjustmentMm: number }

export type SettingOutState = {
  group: number
  byGroup: Record<string, SettingOutGroup>
}

export type SettingOutTriple = { x: number | null; y: number | null; z: number | null }

export type SettingOutNode = {
  id: string
  label: string
  localReady: boolean
  note: string
  global: { center: SettingOutTriple; east: SettingOutTriple; west: SettingOutTriple }
  local: { center: SettingOutTriple; east: SettingOutTriple; west: SettingOutTriple } | null
}

export type SettingOutTable = {
  nodes: SettingOutNode[]
  notes: string[]
  /** True when any node lacks a computable local Y from its own control points. */
  localBlocked: boolean
  /** True when any node lacks a Method B X (m) value for local mode. */
  localXBlocked: boolean
}

type Xy = { x: number; y: number }

type Joint = {
  station?: number
  center?: Xy | null
  east?: Xy | null
  west?: Xy | null
  z?: number | null
}

export function defaultSettingOut(): SettingOutState {
  return { group: 0, byGroup: {} }
}

export function normalizeSettingOut(value: unknown): SettingOutState {
  if (!value || typeof value !== "object") return defaultSettingOut()
  const raw = value as { group?: unknown; byGroup?: unknown }
  const byGroup: Record<string, SettingOutGroup> = {}
  if (raw.byGroup && typeof raw.byGroup === "object") {
    for (const [key, group] of Object.entries(raw.byGroup as Record<string, unknown>)) {
      const id = String(key || "").trim()
      const mm = Number((group as { adjustmentMm?: unknown } | null)?.adjustmentMm)
      if (!id || !Number.isFinite(mm)) continue
      byGroup[id] = { adjustmentMm: mm }
    }
  }
  return { group: Number(raw.group) || 0, byGroup }
}

/** Approved millimetres for one BCM. A BCM with no approved record uses 0 for the calculation. */
export function approvedAdjustmentMm(state: SettingOutState | null | undefined, bcmKey: string) {
  const stored = normalizeSettingOut(state).byGroup[bcmKey]?.adjustmentMm
  return stored == null ? 0 : stored
}

export function settingOutChanged(draft: SettingOutState | null | undefined, approved: SettingOutState | null | undefined) {
  const left = normalizeSettingOut(draft)
  const right = normalizeSettingOut(approved)
  const keys = new Set([...Object.keys(left.byGroup), ...Object.keys(right.byGroup)])
  for (const key of keys) if (left.byGroup[key]?.adjustmentMm !== right.byGroup[key]?.adjustmentMm) return true
  return false
}

export function withSettingOutAdjustment<T extends { settingOut: SettingOutState }>(state: T, bcmKey: string, groupIndex: number, adjustmentMm: number): T {
  return {
    ...state,
    settingOut: {
      group: groupIndex,
      byGroup: { ...state.settingOut.byGroup, [bcmKey]: { adjustmentMm } },
    },
  }
}

export function applySettingOutState(draft: SettingOutState | null | undefined, approved: SettingOutState | null | undefined) {
  const source = draft || defaultSettingOut()
  const saved = normalizeSettingOut(approved)
  const messages: string[] = []
  for (const [key, group] of Object.entries(source.byGroup || {})) {
    if (!Number.isFinite(Number(group?.adjustmentMm))) messages.push(`Elevation adjustment for ${key.replace("::", "–")} must be a finite number.`)
  }
  if (messages.length) return { ok: false as const, settingOut: saved, messages }
  const byGroup: Record<string, SettingOutGroup> = {}
  for (const [key, group] of Object.entries(saved.byGroup)) byGroup[key] = { adjustmentMm: group.adjustmentMm }
  for (const [key, group] of Object.entries(source.byGroup || {})) {
    const id = String(key || "").trim()
    if (!id) continue
    byGroup[id] = { adjustmentMm: Number(group.adjustmentMm) }
  }
  return { ok: true as const, messages: [] as string[], settingOut: { group: Number(source.group) || 0, byGroup } }
}

export function adjustedElevation(theoreticalZ: number | null | undefined, adjustmentMm: number) {
  if (theoreticalZ == null || !Number.isFinite(theoreticalZ) || !Number.isFinite(adjustmentMm)) return null
  return theoreticalZ + adjustmentMm / 1000
}

/**
 * Approved camber millimetres for these stable node ids.
 * No approved camber group returns null, and Setting Out then adds zero camber.
 * A saved blank or unmatched node stays null so it is not treated as an approved zero.
 */
export function approvedCamberByNode(group: ControlLineGroup | undefined, ids: string[]): (number | null)[] | null {
  const aligned = reconcileCamber(group, ids)
  if (!aligned.hasGroup) return null
  return ids.map((_, index) => {
    const value = aligned.cambers[index]
    return value == null || !Number.isFinite(value) ? null : value
  })
}

function finitePoint(point: Xy | null | undefined): point is Xy {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y)
}

function side(point: Xy | null | undefined, z: number | null): SettingOutTriple {
  if (!finitePoint(point)) return { x: null, y: null, z }
  return { x: point.x, y: point.y, z }
}

function methodBLocalXAt(values: (number | null)[] | undefined, index: number) {
  const raw = values?.[index]
  return raw != null && Number.isFinite(raw) ? raw : null
}

function lateralOffset(point: Xy, origin: Xy, yAxis: Xy) {
  const dx = point.x - origin.x
  const dy = point.y - origin.y
  return dx * yAxis.x + dy * yAxis.y
}

function referenceLocalYFrame(
  geom: unknown,
  joints: Joint[],
  ids: string[],
  index: number,
  label: string,
  references: CastingReferences | null | undefined,
  refLabels: string[],
): { origin: Xy; yAxis: Xy } | { error: string } {
  const stored = readReferences(references)
  const knownFirst = new Set(stored.first.filter((id) => ids.includes(id)))
  const id = ids[index] || ""
  let refId = ""
  if (knownFirst.has(id)) {
    refId = id
  } else {
    const target = stored.assign[id]
    if (!target) {
      return { error: `Local Y for ${label || "this node"} needs a Reference Node assignment on the Segment tab.` }
    }
    if (!knownFirst.has(target)) {
      return { error: `Local Y for ${label || "this node"} needs a valid First reference on the Segment tab.` }
    }
    refId = target
  }
  const refIndex = ids.indexOf(refId)
  if (refIndex < 0) {
    return { error: `Local Y for ${label || "this node"} needs a valid First reference on the Segment tab.` }
  }
  const refJoint = joints[refIndex]
  const origin = refJoint?.center
  const refLabel = String(refLabels[refIndex] ?? "").trim() || "the reference node"
  if (!finitePoint(origin)) {
    return { error: `Local Y for ${label || "this node"} needs a Center on ${refLabel}.` }
  }
  const tangent = alignmentTangent(geom, Number(refJoint.station))
  const yAxis = leftNormal(tangent)
  if (!tangent || !yAxis) {
    return { error: `Local Y for ${label || "this node"} needs the alignment tangent at ${refLabel}.` }
  }
  return { origin, yAxis }
}

function localTripleFromStationX(stationX: number, z: number | null): { center: SettingOutTriple; east: SettingOutTriple; west: SettingOutTriple } {
  const triple = { x: stationX, y: null as number | null, z }
  return { center: { ...triple }, east: { ...triple }, west: { ...triple } }
}

/**
 * Global X/Y are the approved Segment control points.
 * Local X uses the approved Method B X (m) row from Construction Stage Deflection for each node (center, east, and west share it).
 * Local Y uses the approved Segment reference per node: origin at that reference node's Center, +Y along the left normal of the alignment tangent at that reference (toward East).
 * Z is the theoretical elevation plus the BCM adjustment plus the approved node camber, in both modes.
 * Omitting approvedCambers means this BCM has no approved camber, so the added camber is zero.
 */
export function buildSettingOutTable(input: {
  labels: string[]
  joints: Joint[]
  ids: string[]
  references: CastingReferences | null | undefined
  geom: unknown
  adjustmentMm: number
  approvedCambers?: (number | null)[] | null
  /** Method B local X (m) per joint index — Construction Stage Deflection row 2. */
  methodLocalX?: (number | null)[]
}): SettingOutTable {
  const notes: string[] = []
  const configured = input.approvedCambers != null
  const labels = input.labels.map((item) => String(item ?? "").trim())
  const nodes: SettingOutNode[] = input.joints.map((joint, index) => {
    const label = labels[index] ?? ""
    const id = input.ids[index] || ""
    const rawCamber = configured ? input.approvedCambers?.[index] : 0
    const camberMm = rawCamber == null || !Number.isFinite(rawCamber) ? null : rawCamber
    if (camberMm == null) {
      const note = `Camber for ${label || "this node"} is missing and needs review.`
      if (!notes.includes(note)) notes.push(note)
    }
    const adjusted = adjustedElevation(joint.z, input.adjustmentMm)
    const z = camberMm != null && adjusted != null ? adjusted + camberMm / 1000 : null
    const global = { center: side(joint.center, z), east: side(joint.east, z), west: side(joint.west, z) }
    const stationX = methodBLocalXAt(input.methodLocalX, index)
    const frame = referenceLocalYFrame(input.geom, input.joints, input.ids, index, label, input.references, labels)
    const frameReady = "origin" in frame
    if (!frameReady) {
      if (!notes.includes(frame.error)) notes.push(frame.error)
      const local = stationX != null ? localTripleFromStationX(stationX, z) : null
      return { id, label, localReady: false, note: frame.error, global, local }
    }
    const localYAt = (point: Xy | null | undefined) => {
      if (!finitePoint(point)) return null
      return lateralOffset(point, frame.origin, frame.yAxis)
    }
    const centerY = localYAt(joint.center)
    const eastY = localYAt(joint.east)
    const westY = localYAt(joint.west)
    const local = {
      center: { x: stationX, y: centerY, z },
      east: { x: stationX, y: eastY, z },
      west: { x: stationX, y: westY, z },
    }
    const localReady = centerY != null && eastY != null && westY != null
    const note = localReady ? "" : `Local Y for ${label || "this node"} needs complete Center, East, and West control points.`
    if (!localReady && !notes.includes(note)) notes.push(note)
    return { id, label, localReady, note, global, local }
  })
  return {
    nodes,
    notes,
    localBlocked: nodes.some((node) => !node.localReady),
    localXBlocked: nodes.some((node) => node.local?.center.x == null),
  }
}

export function settingOutHasGeometry(table: SettingOutTable) {
  return table.nodes.some((node) => node.global.center.x != null && node.global.center.y != null)
}

export function settingOutExportBlock(unsaved: boolean, mode: "global" | "local", table: SettingOutTable) {
  if (unsaved) return SETTING_OUT_UNSAVED_MESSAGE
  if (!settingOutHasGeometry(table)) return SETTING_OUT_EMPTY_MESSAGE
  if (mode === "local" && table.localXBlocked) {
    return "Local coordinates are not exported until every node has a Method B X (m) value from Construction Stage Deflection."
  }
  if (mode === "local" && table.localBlocked) {
    return "Local coordinates are not exported until every node has a valid Segment reference and computable Local Y."
  }
  return ""
}

export function settingOutFileName(projectName: string, packageName: string, startPier: string, endPier: string, mode: "global" | "local", extension: "pdf" | "xlsx") {
  const part = (value: string) => {
    const cleaned = String(value || "").trim().replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "")
    return cleaned || "X"
  }
  const system = mode === "local" ? "Local" : "Global"
  return `${part(projectName)}_${part(packageName)}_${part(startPier)}_${part(endPier)}_${system}_SettingOut.${extension}`
}

export type SettingOutReport = {
  projectName: string
  packageName: string
  bcmLabel: string
  mode: "Global" | "Local"
  adjustmentMm: number
  generatedOn: string
  piers: Array<{ name: string; x: number | null; y: number | null; z: number | null }>
  nodes: Array<{ label: string; center: SettingOutTriple; east: SettingOutTriple; west: SettingOutTriple }>
}

export function settingOutReport(input: {
  projectName: string
  packageName: string
  bcmLabel: string
  mode: "global" | "local"
  adjustmentMm: number
  generatedAt: Date
  piers: Array<{ name?: string; x?: number | null; y?: number | null; z?: number | null }>
  table: SettingOutTable
}): SettingOutReport {
  const useLocal = input.mode === "local"
  return {
    projectName: input.projectName,
    packageName: input.packageName,
    bcmLabel: input.bcmLabel,
    mode: useLocal ? "Local" : "Global",
    adjustmentMm: input.adjustmentMm,
    generatedOn: input.generatedAt.toISOString().slice(0, 10),
    piers: input.piers.map((pier) => ({
      name: String(pier.name || ""),
      x: pier.x != null && Number.isFinite(pier.x) ? pier.x : null,
      y: pier.y != null && Number.isFinite(pier.y) ? pier.y : null,
      z: pier.z != null && Number.isFinite(pier.z) ? pier.z : null,
    })),
    nodes: input.table.nodes.map((node) => {
      const source = useLocal ? node.local : node.global
      const empty = { x: null, y: null, z: null }
      return { label: node.label, center: source?.center || empty, east: source?.east || empty, west: source?.west || empty }
    }),
  }
}
