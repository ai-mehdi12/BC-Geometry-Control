import { applyCastingReferences } from "./geometry/casting-reference"
import { groupEndGap, layoutMethodB, nodeStorageId } from "./geometry/method-b"
import { picture, type AppState } from "./model"

/** Approved Segment control-point layout for one BCM. The same call the Segment tab draws. */
export function controlLayoutForGroup(state: AppState, groupIndex: number) {
  const selected = picture({ ...state, segment: { ...state.segment, group: groupIndex } })
  const offset = Number(state.info.controlPointOffset) || 0
  const layout = layoutMethodB({
    piers: selected.frame.piers,
    gap: groupEndGap(selected.group),
    segments: selected.segments,
    offset,
    geom: selected.appliedGeom,
    profile: selected.appliedProfile,
    finalLabel: selected.group.finalLabel,
  })
  const count = layout.joints.length
  const ids = layout.joints.map((_, index) => nodeStorageId(selected.key, index, count))
  const oriented = applyCastingReferences({
    layout,
    geom: selected.appliedGeom,
    references: selected.group.references,
    ids,
    eastOffset: offset,
    westOffset: offset,
  })
  return {
    layout: oriented,
    ids,
    key: selected.key,
    geom: selected.appliedGeom,
    frame: selected.frame,
  }
}
