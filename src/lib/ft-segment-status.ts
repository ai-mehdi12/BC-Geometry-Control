import { activeCastingApproval, castingApprovalsFor, normalizeCastingApprovals } from "./casting-approval"
import { controlLayoutForGroup } from "./control-layout"
import { readReferences, type CastingReferences } from "./geometry/casting-reference"
import { normalizeFormTraveller, type FtNodeState } from "./form-traveller"
import { picture, type AppState } from "./model"
import { normalizeSurveys } from "./survey-submission"

export const FT_SEGMENT_STATUSES = ["Not Cast", "Waiting", "Ready", "Cast"] as const

export type FtSegmentStatus = (typeof FT_SEGMENT_STATUSES)[number]

export const FT_SEQUENCE_NOT_ELIGIBLE =
  "This segment is not eligible for an F/T setting until the preceding segment on the same side has a submitted survey."

export const FT_SEQUENCE_CAST_LOCKED =
  "This segment is Cast. Its approved F/T setting and survey stay unchanged."

/**
 * Predecessor of each node from saved segment order and reference assignments.
 * A null predecessor is an initial First/self-referenced joint.
 * Nodes that are not on a reference chain are omitted.
 * Label text is not used.
 */
export function constructionPredecessors(ids: string[], references: CastingReferences | null | undefined) {
  const stored = readReferences(references)
  const known = new Set(ids)
  const roots = new Set<string>()
  for (const id of stored.first) if (known.has(id)) roots.add(id)
  for (const id of ids) if (stored.assign[id] === id) roots.add(id)
  const predecessor = new Map<string, string | null>()
  for (const root of roots) predecessor.set(root, null)
  for (const root of roots) {
    const rootIndex = ids.indexOf(root)
    const members = ids.filter((id) => !roots.has(id) && stored.assign[id] === root)
    const before = members.filter((id) => ids.indexOf(id) < rootIndex).sort((left, right) => ids.indexOf(right) - ids.indexOf(left))
    const after = members.filter((id) => ids.indexOf(id) > rootIndex).sort((left, right) => ids.indexOf(left) - ids.indexOf(right))
    linkChain(predecessor, root, before)
    linkChain(predecessor, root, after)
  }
  return predecessor
}

function linkChain(predecessor: Map<string, string | null>, root: string, chain: string[]) {
  let previous = root
  for (const id of chain) {
    if (!predecessor.has(id)) predecessor.set(id, previous)
    previous = id
  }
}

export function ftSegmentStatus(input: {
  nodeId: string
  predecessors: ReadonlyMap<string, string | null>
  castingApproved: boolean
  surveySubmitted: boolean
  predecessorSurveySubmitted: boolean
}): FtSegmentStatus {
  if (input.surveySubmitted) return "Cast"
  if (input.castingApproved) return "Ready"
  if (!input.predecessors.has(input.nodeId)) return "Not Cast"
  const predecessor = input.predecessors.get(input.nodeId)
  if (predecessor === null || (predecessor && input.predecessorSurveySubmitted)) return "Waiting"
  return "Not Cast"
}

export function ftSegmentStatusList(input: {
  ids: string[]
  references: CastingReferences | null | undefined
  castingApprovedIds: ReadonlySet<string>
  surveyedIds: ReadonlySet<string>
}) {
  const predecessors = constructionPredecessors(input.ids, input.references)
  return input.ids.map((id) => ({
    id,
    status: ftSegmentStatus({
      nodeId: id,
      predecessors,
      castingApproved: input.castingApprovedIds.has(id),
      surveySubmitted: input.surveyedIds.has(id),
      predecessorSurveySubmitted: Boolean(predecessors.get(id) && input.surveyedIds.has(String(predecessors.get(id)))),
    }),
  }))
}

function surveyedNodeIds(state: AppState, bcmKey: string) {
  const group = normalizeSurveys(state.surveys).byGroup[bcmKey]
  const ids = new Set<string>()
  for (const [id, node] of Object.entries(group?.nodes || {})) {
    if (node.approved) ids.add(id)
  }
  return ids
}

function approvedCastingIds(state: AppState, bcmKey: string, nodeIds: string[]) {
  const projectId = state.projectId
  const packageName = state.info.packageName || ""
  const ids = new Set<string>()
  for (const id of nodeIds) {
    if (activeCastingApproval(castingApprovalsFor(state.castingApproval, projectId, packageName, bcmKey, id))) ids.add(id)
  }
  return ids
}

function sameFtNode(left: FtNodeState | undefined, right: FtNodeState | undefined) {
  return JSON.stringify(left || null) === JSON.stringify(right || null)
}

/** Reject F/T edits and casting-approval changes that the saved sequence does not allow. Survey-only saves are left unchanged. */
export function ftSequenceWriteBlock(previous: AppState, next: AppState) {
  const projectId = previous.projectId
  const packageName = previous.info.packageName || ""
  const beforeFt = normalizeFormTraveller(previous.formTraveller)
  const afterFt = normalizeFormTraveller(next.formTraveller)
  const beforeApprovals = normalizeCastingApprovals(previous.castingApproval)
  const afterApprovals = normalizeCastingApprovals(next.castingApproval)
  const view = picture(previous)
  for (let group = 0; group <= view.maxStart; group += 1) {
    const layout = controlLayoutForGroup(previous, group)
    const labels = new Map(layout.ids.map((id, index) => [id, layout.layout.nodes[index]?.label || id]))
    const statuses = new Map(ftSegmentStatusList({
      ids: layout.ids,
      references: picture({ ...previous, segment: { ...previous.segment, group } }).group.references,
      castingApprovedIds: approvedCastingIds(previous, layout.key, layout.ids),
      surveyedIds: surveyedNodeIds(previous, layout.key),
    }).map((row) => [row.id, row.status]))
    for (const id of layout.ids) {
      const status = statuses.get(id) || "Not Cast"
      const label = labels.get(id) || id
      if (!sameFtNode(beforeFt.byGroup[layout.key]?.nodes[id], afterFt.byGroup[layout.key]?.nodes[id])) {
        if (status === "Not Cast") return `${label}: ${FT_SEQUENCE_NOT_ELIGIBLE}`
        if (status === "Cast") return `${label}: ${FT_SEQUENCE_CAST_LOCKED}`
      }
      const beforeActive = activeCastingApproval(castingApprovalsFor(beforeApprovals, projectId, packageName, layout.key, id))
      const afterActive = activeCastingApproval(castingApprovalsFor(afterApprovals, projectId, packageName, layout.key, id))
      if ((beforeActive?.id || "") !== (afterActive?.id || "") && (status === "Not Cast" || status === "Cast")) {
        return status === "Cast" ? `${label}: ${FT_SEQUENCE_CAST_LOCKED}` : `${label}: ${FT_SEQUENCE_NOT_ELIGIBLE}`
      }
    }
  }
  return ""
}
