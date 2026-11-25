import { finalBoundaryLabel, groupEndGap, layoutMethodB, nodeStorageId } from "./geometry/method-b"
import { type AppState, fmt, picture, readNumber } from "./model"

/** Read-only geometry rows. Editable node numbers use -1. Stage data rows use 0+. */
export const ROW_X = -3
export const ROW_THEORETICAL = -2
export const ROW_NODES = -1

export type DeflectionColumn = {
  /** Stable identity (`BCM key` + node index, or `#final`). Display `label` is not the key. */
  id?: string
  label: string
  nodeNumber: number | null
}

export type DeflectionStageRow = {
  name: string
  deflections: (number | null)[]
}

export type DeflectionGroupData = {
  nodes: DeflectionColumn[]
  stages: DeflectionStageRow[]
  /** Labels consumed by a rename match. Not saved. */
  absorbedLabels?: string[]
}

export type ConstructionDeflectionState = {
  group: number
  byGroup: Record<string, DeflectionGroupData>
}

export function defaultConstructionDeflection(): ConstructionDeflectionState {
  return { group: 0, byGroup: {} }
}

/** Approved Method B nodes for one pier group: same layout call the Segment tab uses. */
export function methodBDeflectionReference(state: AppState, groupIndex?: number) {
  const idx = groupIndex ?? state.constructionDeflection?.group ?? state.segment.group ?? 0
  const view = picture({ ...state, segment: { ...state.segment, group: idx } })
  const gap = groupEndGap(view.group)
  const laid = layoutMethodB({
    piers: view.frame.piers,
    gap,
    segments: view.segments,
    offset: Number(state.info.controlPointOffset) || 0,
    geom: view.appliedGeom,
    profile: view.appliedProfile,
    finalLabel: view.group.finalLabel,
  })
  const last = view.segments[view.segments.length - 1]
  return {
    labels: laid.nodes.map((node) => node.label),
    localX: laid.localX.slice(),
    elevations: laid.joints.map((joint) => (joint.z != null && Number.isFinite(joint.z) ? joint.z : null)),
    ids: laid.nodes.map((_, index) => nodeStorageId(view.key, index, laid.nodes.length)),
    legacyFinalLabel: finalBoundaryLabel(String(last?.label || "")),
    gap,
    bcmKey: view.key,
  }
}

/** Segment labels plus the trailing boundary column (e.g. S05+1). Length is segments + 1. */
export function deflectionColumnLabels(state: AppState, groupIndex?: number) {
  return methodBDeflectionReference(state, groupIndex).labels
}

/** Profile elevations (m) at Method B boundary stations. Same Z as the Segment tab center control points. */
export function theoreticalBoundaryElevations(state: AppState, groupIndex?: number): (number | null)[] {
  return methodBDeflectionReference(state, groupIndex).elevations
}

export function formatTheoreticalElevationM(value: number | null | undefined) {
  return fmt(value, 4)
}

export function parseClipboardGrid(text: string): string[][] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  const lines = normalized.split("\n")
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
  if (!lines.length) return []
  return lines.map((line) => line.split("\t"))
}

export function readInteger(value: string) {
  const text = String(value).trim().replace(/,/g, "")
  if (text === "") return null
  if (!/^-?\d+$/.test(text)) return undefined
  const n = Number(text)
  return Number.isFinite(n) ? n : undefined
}

export function readDeflectionMm(value: string) {
  const text = String(value).trim().replace(/,/g, "")
  if (text === "") return null
  if (text === "-" || text === "." || text === "-.") return undefined
  const n = readNumber(text)
  return n == null ? undefined : n
}

export function formatDeflectionMm(value: number | null) {
  if (value == null || !Number.isFinite(value)) return ""
  return Object.is(value, -0) ? "0" : String(value)
}

function columnNode(id: string, label: string, nodeNumber: number | null): DeflectionColumn {
  return id ? { id, label, nodeNumber } : { label, nodeNumber }
}

/**
 * Match saved deflection cells to the current nodes.
 * Identity wins over the display label, so renaming the final node keeps its values.
 * Older rows that have no id still match by label, and a renamed final node also matches its generated `{last}+1` label.
 */
export function reconcileDeflectionGroup(
  stored: DeflectionGroupData | undefined,
  labels: string[],
  ids?: string[],
  legacyFinalLabel?: string,
): DeflectionGroupData {
  const oldNodes = stored?.nodes || []
  const columnIds = ids && ids.length === labels.length ? ids : labels.map(() => "")
  const used = new Set<number>()
  const absorbedLabels: string[] = []
  const claim = (predicate: (node: DeflectionColumn) => boolean) => {
    const index = oldNodes.findIndex((node, i) => !used.has(i) && predicate(node))
    if (index >= 0) used.add(index)
    return index
  }
  const matched = labels.map((label, col) => {
    const id = columnIds[col] || ""
    let oldIndex = id ? claim((node) => node.id === id) : -1
    if (oldIndex < 0) oldIndex = claim((node) => node.label === label)
    if (oldIndex < 0 && id.endsWith("#final") && legacyFinalLabel && legacyFinalLabel !== label) {
      oldIndex = claim((node) => node.label === legacyFinalLabel)
    }
    if (oldIndex >= 0 && oldNodes[oldIndex].label !== label) absorbedLabels.push(oldNodes[oldIndex].label)
    const nodeNumber = oldIndex >= 0 ? (oldNodes[oldIndex].nodeNumber ?? null) : null
    return { oldIndex, node: columnNode(id, label, nodeNumber) }
  })
  const stages = (stored?.stages || []).map((stage) => ({
    name: stage.name,
    deflections: matched.map(({ oldIndex }) => (oldIndex >= 0 ? (stage.deflections[oldIndex] ?? null) : null)),
  }))
  return { nodes: matched.map(({ node }) => node), stages, absorbedLabels }
}

/** Keep values whose identity and label are no longer on the approved node list instead of dropping them. */
export function preserveUnmatchedNodes(projected: DeflectionGroupData, stored: DeflectionGroupData | undefined): DeflectionGroupData {
  const cleaned = { nodes: projected.nodes.map((node) => ({ ...node })), stages: projected.stages.map((stage) => ({ ...stage, deflections: stage.deflections.slice() })) }
  if (!stored) return cleaned
  const shownLabels = new Set(projected.nodes.map((node) => node.label))
  const shownIds = new Set(projected.nodes.map((node) => node.id).filter((id): id is string => Boolean(id)))
  const absorbed = new Set(projected.absorbedLabels || [])
  const extraIndexes = stored.nodes
    .map((node, index) => {
      if (node.id && shownIds.has(node.id)) return -1
      if (shownLabels.has(node.label) || absorbed.has(node.label)) return -1
      return index
    })
    .filter((index) => index >= 0)
  if (!extraIndexes.length) return cleaned
  return {
    nodes: [...cleaned.nodes, ...extraIndexes.map((index) => ({ ...stored.nodes[index] }))],
    stages: cleaned.stages.map((stage, row) => ({
      name: stage.name,
      deflections: [...stage.deflections, ...extraIndexes.map((index) => stored.stages[row]?.deflections[index] ?? null)],
    })),
  }
}

export function deflectionReviewMessage(stored: DeflectionGroupData | undefined, labels: string[], ids?: string[], legacyFinalLabel?: string) {
  if (!stored) return ""
  const current = new Set(labels)
  const currentIds = new Set((ids || []).filter(Boolean))
  const stale = stored.nodes.filter((node, index) => {
    if (node.id && currentIds.has(node.id)) return false
    if (current.has(node.label)) return false
    if (legacyFinalLabel && node.label === legacyFinalLabel && (ids || []).some((id) => id.endsWith("#final"))) return false
    if (node.nodeNumber != null) return true
    return stored.stages.some((stage) => stage.deflections[index] != null)
  })
  if (!stale.length) return ""
  return `Construction stage data for ${stale.map((node) => node.label || "a removed node").join(", ")} does not match the approved nodes and needs review. Those values were kept.`
}

export function deflectionGroupKey(state: AppState) {
  return String(state.constructionDeflection?.group ?? state.segment.group ?? 0)
}

export function deflectionGroupForState(state: AppState, labels: string[], ids?: string[], legacyFinalLabel?: string) {
  const key = deflectionGroupKey(state)
  const stored = state.constructionDeflection?.byGroup[key]
  return reconcileDeflectionGroup(stored, labels, ids, legacyFinalLabel)
}

export function deflectionGroupsEqual(a: DeflectionGroupData, b: DeflectionGroupData) {
  if (a.nodes.length !== b.nodes.length || a.stages.length !== b.stages.length) return false
  for (let i = 0; i < a.nodes.length; i++) {
    if ((a.nodes[i].id || "") !== (b.nodes[i].id || "")) return false
    if (a.nodes[i].label !== b.nodes[i].label || a.nodes[i].nodeNumber !== b.nodes[i].nodeNumber) return false
  }
  for (let r = 0; r < a.stages.length; r++) {
    if (a.stages[r].name !== b.stages[r].name) return false
    if (a.stages[r].deflections.length !== b.stages[r].deflections.length) return false
    for (let c = 0; c < a.stages[r].deflections.length; c++) {
      if (a.stages[r].deflections[c] !== b.stages[r].deflections[c]) return false
    }
  }
  return true
}

export function constructionDeflectionChanged(draft: AppState, approved: AppState) {
  const draftGroup = draft.constructionDeflection?.group ?? 0
  const approvedGroup = approved.constructionDeflection?.group ?? 0
  if (draftGroup !== approvedGroup) return true
  const keys = new Set([
    ...Object.keys(draft.constructionDeflection?.byGroup || {}),
    ...Object.keys(approved.constructionDeflection?.byGroup || {}),
  ])
  for (const key of keys) {
    const groupIndex = /^\d+$/.test(key) ? Number(key) : 0
    const reference = methodBDeflectionReference(approved, groupIndex)
    const draftView = reconcileDeflectionGroup(draft.constructionDeflection?.byGroup[key], reference.labels, reference.ids, reference.legacyFinalLabel)
    const approvedView = reconcileDeflectionGroup(approved.constructionDeflection?.byGroup[key], reference.labels, reference.ids, reference.legacyFinalLabel)
    if (!deflectionGroupsEqual(draftView, approvedView)) return true
  }
  return false
}

export function normalizeConstructionDeflection(saved: unknown): ConstructionDeflectionState {
  const raw = saved as ConstructionDeflectionState | undefined
  if (!raw || typeof raw !== "object") return defaultConstructionDeflection()
  const byGroup: Record<string, DeflectionGroupData> = {}
  for (const [key, value] of Object.entries(raw.byGroup || {})) {
    const group = value as DeflectionGroupData
    const nodes = (group?.nodes || []).map((node) => {
      const column: DeflectionColumn = {
        label: String(node?.label || ""),
        nodeNumber: node?.nodeNumber == null || !Number.isFinite(Number(node.nodeNumber)) ? null : Number(node.nodeNumber),
      }
      if (typeof node?.id === "string" && node.id.trim()) column.id = node.id.trim()
      return column
    })
    const stages = (group?.stages || []).map((stage) => ({
      name: String(stage?.name || ""),
      deflections: (stage?.deflections || []).map((cell) =>
        cell == null || !Number.isFinite(Number(cell)) ? null : Number(cell),
      ),
    }))
    byGroup[key] = { nodes, stages }
  }
  return {
    group: Number(raw.group) || 0,
    byGroup,
  }
}

export function constructionDeflectionProblems(state: AppState, labelSource: AppState = state) {
  const problems: string[] = []
  const keys = Object.keys(state.constructionDeflection?.byGroup || {})
  const checkKeys = keys.length ? keys : [String(state.segment.group || 0)]
  for (const key of checkKeys) {
    const groupIndex = Number(key) || 0
    const labels = deflectionColumnLabels(labelSource, groupIndex)
    if (!labels.length) continue
    const group = deflectionGroupForState({ ...state, segment: { ...state.segment, group: groupIndex } }, labels)
    group.nodes.forEach((node, index) => {
      if (node.nodeNumber != null && (!Number.isInteger(node.nodeNumber) || node.nodeNumber <= 0)) {
        problems.push(`Node number for ${node.label || `column ${index + 1}`} must be a positive integer.`)
      }
    })
    group.stages.forEach((stage, row) => {
      const label = stage.name.trim() || `Stage row ${row + 1}`
      if (!stage.name.trim() && stage.deflections.some((value) => value != null)) {
        problems.push(`Construction stage row ${row + 1} needs a name when deflection values are entered.`)
      }
      stage.deflections.forEach((value, col) => {
        if (value != null && (typeof value !== "number" || !Number.isFinite(value))) {
          problems.push(`Deflection for ${label} at ${labels[col] || `column ${col + 1}`} is not a valid number.`)
        }
      })
    })
    if (group.nodes.length !== labels.length) {
      problems.push(`Construction stage deflection columns do not match the approved segment list for pier group ${key}.`)
    }
    for (let i = 0; i < labels.length; i++) {
      if (group.nodes[i]?.label !== labels[i]) {
        problems.push(`Construction stage deflection column ${i + 1} is out of sync with segment ${labels[i]}.`)
        break
      }
    }
  }
  return problems
}

export function applyConstructionDeflection(draft: AppState, approved: AppState = draft) {
  const messages = constructionDeflectionProblems(
    {
      ...approved,
      constructionDeflection: draft.constructionDeflection ?? defaultConstructionDeflection(),
      segment: approved.segment,
    },
    approved,
  )
  if (messages.length) return { ok: false as const, state: approved, messages }
  const candidate = {
    ...approved,
    constructionDeflection: normalizeConstructionDeflection(draft.constructionDeflection),
    segment: draft.segment,
  }
  const byGroup: Record<string, DeflectionGroupData> = {}
  const keys = new Set([
    ...Object.keys(candidate.constructionDeflection.byGroup),
    ...Object.keys(approved.constructionDeflection?.byGroup || {}),
  ])
  for (const key of keys) {
    const groupIndex = /^\d+$/.test(key) ? Number(key) : 0
    const reference = methodBDeflectionReference(approved, groupIndex)
    const stored = candidate.constructionDeflection.byGroup[key]
    const aligned = preserveUnmatchedNodes(
      reconcileDeflectionGroup(stored, reference.labels, reference.ids, reference.legacyFinalLabel),
      stored,
    )
    byGroup[key] = { nodes: aligned.nodes, stages: aligned.stages }
  }
  const activeKey = deflectionGroupKey(candidate)
  if (!byGroup[activeKey]) {
    const groupIndex = /^\d+$/.test(activeKey) ? Number(activeKey) : 0
    const reference = methodBDeflectionReference(approved, groupIndex)
    const aligned = reconcileDeflectionGroup(undefined, reference.labels, reference.ids, reference.legacyFinalLabel)
    byGroup[activeKey] = { nodes: aligned.nodes, stages: aligned.stages }
  }
  return {
    ok: true as const,
    messages: [] as string[],
    state: {
      ...approved,
      applyNote: "",
      constructionDeflection: {
        group: Number(activeKey) || 0,
        byGroup,
      },
    },
  }
}

export function setDeflectionGroup(
  state: AppState,
  group: DeflectionGroupData,
  columnLabels: string[],
  columnIds?: string[],
  legacyFinalLabel?: string,
): AppState {
  const key = deflectionGroupKey(state)
  const groupIndex = Number(key) || 0
  const stored = state.constructionDeflection?.byGroup[key]
  const normalized = preserveUnmatchedNodes(reconcileDeflectionGroup(group, columnLabels, columnIds, legacyFinalLabel), stored)
  return {
    ...state,
    constructionDeflection: {
      group: groupIndex,
      byGroup: {
        ...(state.constructionDeflection?.byGroup || {}),
        [key]: normalized,
      },
    },
  }
}
