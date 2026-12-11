/** Camber for one stable node. The id is the BCM node identity, not the display label. */
export type CamberNode = {
  id: string
  camber: number | null
}

/** Survey stage chosen for one segment on the Control Line table. */
export type SurveyStageChoice = {
  id: string
  stage: string
}

/** Approved or draft camber for one BCM. Control-line numbers are not stored. */
export type ControlLineGroup = {
  nodes: CamberNode[]
  surveyStages?: SurveyStageChoice[]
}

export type ControlLineState = {
  group: number
  byGroup: Record<string, ControlLineGroup>
}

export const CONTROL_LINE_LEADING_ROWS = [
  "Segment Label",
  "X (m)",
  "Theoretical Elevation (m)",
  "Camber (mm)",
  "Node Number",
] as const

export function defaultControlLine(): ControlLineState {
  return { group: 0, byGroup: {} }
}

export function controlLineRowOrder(stageNames: string[]) {
  return [...CONTROL_LINE_LEADING_ROWS, ...stageNames.map((name) => controlLineStageLabel(name))]
}

/** Row label for one stage. Matches the approved Construction Stage Deflection name. */
export function controlLineStageLabel(stageName: string) {
  return String(stageName || "").trim() || "Stage"
}

/** Control Line = Deflection + Camber. A blank deflection or a blank camber stays blank. */
export function controlLineMm(deflection: number | null, camber: number | null): number | null {
  if (deflection == null || !Number.isFinite(deflection)) return null
  if (camber == null || !Number.isFinite(camber)) return null
  return deflection + camber
}

export function stageControlLine(deflections: (number | null)[], cambers: (number | null)[]): (number | null)[] {
  return deflections.map((deflection, index) => controlLineMm(deflection, cambers[index] ?? null))
}

/**
 * Approved control lines. Without an approved camber group, every cell stays blank
 * so unsaved default zeros are not treated as approved input.
 */
export function approvedStageControlLine(
  deflections: (number | null)[],
  approvedGroup: ControlLineGroup | undefined,
  ids: string[],
): (number | null)[] {
  if (!approvedGroup) return deflections.map(() => null)
  const aligned = reconcileCamber(approvedGroup, ids)
  return stageControlLine(deflections, aligned.cambers)
}

export function camberApprovalMessage(group: ControlLineGroup | undefined) {
  if (group && group.nodes.some((node) => node.id)) return ""
  return "Camber approval is required for this BCM."
}

export function reconcileCamber(stored: ControlLineGroup | undefined, ids: string[]) {
  const byId = new Map((stored?.nodes || []).filter((node) => node.id).map((node) => [node.id, node.camber]))
  const known = new Set(ids)
  const cambers = ids.map((id) => (stored && byId.has(id) ? (byId.get(id) ?? null) : null))
  const preserved = (stored?.nodes || []).filter((node) => node.id && !known.has(node.id))
  const stale = preserved.filter((node) => node.camber != null)
  const review = stale.length
    ? `Camber for ${stale.map((node) => node.id).join(", ")} does not match the approved nodes and needs review. Those values were kept.`
    : ""
  return { cambers, preserved, review, hasGroup: Boolean(stored && stored.nodes.some((node) => node.id)) }
}

/** Nodes with no saved camber display 0. A saved blank cell stays blank. */
export function displayedCambers(cambers: (number | null)[], hasGroup: boolean): (number | null)[] {
  if (!hasGroup) return cambers.map(() => 0)
  return cambers.slice()
}

export function pasteCamberRow(cambers: (number | null)[], startCol: number, cells: (number | null | undefined)[]) {
  const next = cambers.slice()
  cells.forEach((value, offset) => {
    const column = startCol + offset
    if (column < 0 || column >= next.length) return
    if (value === undefined) return
    next[column] = value
  })
  return next
}

export function buildControlLineTable(input: {
  labels: string[]
  ids: string[]
  localX: number[]
  elevations: (number | null)[]
  nodeNumbers: (number | null)[]
  stages: { name: string; deflections: (number | null)[] }[]
  draftGroup: ControlLineGroup | undefined
  approvedGroup: ControlLineGroup | undefined
}) {
  const draft = reconcileCamber(input.draftGroup, input.ids)
  const approved = reconcileCamber(input.approvedGroup, input.ids)
  const source = draft.hasGroup ? draft : approved
  const cambers = displayedCambers(source.cambers, source.hasGroup)
  const stages = input.stages.map((stage) => ({
    name: stage.name,
    controlLines: source.hasGroup ? stageControlLine(stage.deflections, cambers) : stage.deflections.map(() => null),
  }))
  return {
    rows: controlLineRowOrder(input.stages.map((stage) => stage.name)),
    labels: input.labels,
    ids: input.ids,
    localX: input.localX,
    elevations: input.elevations,
    nodeNumbers: input.nodeNumbers,
    cambers,
    surveyStages: input.ids.map((id) => surveyStageForNode(input.draftGroup ? input.draftGroup : input.approvedGroup, id)),
    stages,
    approvalMessage: camberApprovalMessage(input.approvedGroup),
    review: source.review,
  }
}

export function normalizeControlLine(saved: unknown): ControlLineState {
  const raw = saved as ControlLineState | undefined
  if (!raw || typeof raw !== "object") return defaultControlLine()
  const byGroup: Record<string, ControlLineGroup> = {}
  for (const [key, value] of Object.entries(raw.byGroup || {})) {
    const nodes = (value?.nodes || [])
      .map((node) => {
        const id = String(node?.id || "").trim()
        if (!id) return null
        const camber = node?.camber
        return {
          id,
          camber: camber == null || !Number.isFinite(Number(camber)) ? null : Number(camber),
        }
      })
      .filter((node): node is CamberNode => Boolean(node))
    const surveyStages = surveyStageChoices(value)
    byGroup[key] = surveyStages.length ? { nodes, surveyStages } : { nodes }
  }
  return { group: Number(raw.group) || 0, byGroup }
}

export function surveyStageChoices(group: ControlLineGroup | undefined): SurveyStageChoice[] {
  const seen = new Set<string>()
  const choices: SurveyStageChoice[] = []
  for (const item of group?.surveyStages || []) {
    const id = String(item?.id || "").trim()
    const stage = String(item?.stage || "").trim()
    if (!id || !stage || seen.has(id)) continue
    seen.add(id)
    choices.push({ id, stage })
  }
  return choices
}

/** Stage assigned on Control Line for this segment node inside the current project and package. */
export function surveyStageForNode(group: ControlLineGroup | undefined, nodeId: string) {
  const id = String(nodeId || "").trim()
  if (!id) return ""
  return surveyStageChoices(group).find((item) => item.id === id)?.stage || ""
}

function sameSurveyStages(a: ControlLineGroup | undefined, b: ControlLineGroup | undefined) {
  const left = surveyStageChoices(a)
  const right = surveyStageChoices(b)
  if (left.length !== right.length) return false
  const byId = new Map(right.map((item) => [item.id, item.stage]))
  return left.every((item) => byId.get(item.id) === item.stage)
}

export function controlLineGroupsEqual(a: ControlLineGroup | undefined, b: ControlLineGroup | undefined) {
  const left = a?.nodes || []
  const right = b?.nodes || []
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    if (left[i].id !== right[i].id || left[i].camber !== right[i].camber) return false
  }
  return sameSurveyStages(a, b)
}

export function controlLineChanged(draft: ControlLineState | undefined, approved: ControlLineState | undefined) {
  const left = draft || defaultControlLine()
  const right = approved || defaultControlLine()
  if ((left.group || 0) !== (right.group || 0)) return true
  const keys = new Set([...Object.keys(left.byGroup), ...Object.keys(right.byGroup)])
  for (const key of keys) {
    if (!controlLineGroupsEqual(left.byGroup[key], right.byGroup[key])) return true
  }
  return false
}

export function withControlLineGroup<T extends { controlLine: ControlLineState }>(
  state: T,
  bcmKey: string,
  groupIndex: number,
  ids: string[],
  cambers: (number | null)[],
): T {
  const previous = state.controlLine?.byGroup?.[bcmKey]
  const kept = reconcileCamber(previous, ids).preserved
  const nodes = [...ids.map((id, index) => ({ id, camber: cambers[index] ?? null })), ...kept]
  return {
    ...state,
    controlLine: {
      group: groupIndex,
      byGroup: {
        ...(state.controlLine?.byGroup || {}),
        [bcmKey]: groupWithSurveyStages(nodes, previous),
      },
    },
  }
}

export function withControlLineSurveyStage<T extends { controlLine: ControlLineState }>(
  state: T,
  bcmKey: string,
  groupIndex: number,
  ids: string[],
  column: number,
  stageName: string,
): T {
  const previous = state.controlLine?.byGroup?.[bcmKey]
  const id = String(ids[column] || "").trim()
  const stage = String(stageName || "").trim()
  const choices = surveyStageChoices(previous).filter((item) => item.id !== id)
  if (id && stage) choices.push({ id, stage })
  return {
    ...state,
    controlLine: {
      group: groupIndex,
      byGroup: {
        ...(state.controlLine?.byGroup || {}),
        [bcmKey]: choices.length ? { nodes: previous?.nodes || [], surveyStages: choices } : { nodes: previous?.nodes || [] },
      },
    },
  }
}

function groupWithSurveyStages(nodes: CamberNode[], previous: ControlLineGroup | undefined): ControlLineGroup {
  const surveyStages = surveyStageChoices(previous)
  return surveyStages.length ? { nodes, surveyStages } : { nodes }
}

export function applyControlLineState(draft: ControlLineState | undefined, approved: ControlLineState | undefined) {
  const source = draft || defaultControlLine()
  const saved = approved || defaultControlLine()
  const messages: string[] = []
  for (const [key, group] of Object.entries(source.byGroup)) {
    for (const node of group.nodes) {
      if (!String(node.id || "").trim()) messages.push(`Camber for ${key} is missing a node identity.`)
      if (node.camber != null && !Number.isFinite(node.camber)) messages.push(`Camber for ${key} must be a finite number.`)
    }
  }
  if (messages.length) return { ok: false as const, controlLine: saved, messages }
  const byGroup: Record<string, ControlLineGroup> = {}
  for (const [key, group] of Object.entries(saved.byGroup)) {
    byGroup[key] = groupWithSurveyStages(
      group.nodes.map((node) => ({ id: node.id, camber: node.camber })),
      group,
    )
  }
  for (const [key, group] of Object.entries(source.byGroup)) {
    byGroup[key] = groupWithSurveyStages(
      group.nodes.map((node) => ({
        id: String(node.id || "").trim(),
        camber: node.camber == null || !Number.isFinite(node.camber) ? null : node.camber,
      })),
      group,
    )
  }
  return { ok: true as const, messages: [] as string[], controlLine: { group: Number(source.group) || 0, byGroup } }
}
