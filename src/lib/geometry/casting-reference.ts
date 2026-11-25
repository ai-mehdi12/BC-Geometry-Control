import { alignmentTangent } from "./span"

/** Columns of Define Segment Length, in display order. */
export const SEGMENT_TABLE_COLUMNS = ["#", "Segment Node Label", "First", "Reference Node", "X (m)", "Length (m)"] as const

export type CastingReferences = {
  /** Stable node ids checked as First. Each uses its own alignment tangent. */
  first: string[]
  /** Dependent node id → First node id. A missing entry keeps the local tangent. */
  assign: Record<string, string>
}

type Xy = { x: number; y: number }

type Sample = {
  station?: number
  center?: Xy | null
  east?: Xy | null
  west?: Xy | null
  z?: number | null
  alignmentEast?: Xy | null
  alignmentWest?: Xy | null
  first?: boolean
  normal?: Xy | null
}

type OrientedLayout = {
  joints?: Sample[]
  segments?: Array<{
    station0?: number
    station1?: number
    outline?: Sample[]
    [key: string]: unknown
  }>
  [key: string]: unknown
}

export function emptyReferences(): CastingReferences {
  return { first: [], assign: {} }
}

export function readReferences(value: unknown): CastingReferences {
  if (!value || typeof value !== "object") return emptyReferences()
  const raw = value as { first?: unknown; assign?: unknown }
  const first: string[] = []
  if (Array.isArray(raw.first)) {
    for (const item of raw.first) {
      const id = String(item || "").trim()
      if (id && !first.includes(id)) first.push(id)
    }
  }
  const assign: Record<string, string> = {}
  if (raw.assign && typeof raw.assign === "object") {
    for (const [key, target] of Object.entries(raw.assign as Record<string, unknown>)) {
      const id = String(key || "").trim()
      const ref = String(target || "").trim()
      if (id && ref) assign[id] = ref
    }
  }
  return { first, assign }
}

export function referencesEqual(left: unknown, right: unknown) {
  const a = readReferences(left)
  const b = readReferences(right)
  if (a.first.length !== b.first.length) return false
  const af = [...a.first].sort()
  const bf = [...b.first].sort()
  if (af.some((id, index) => id !== bf[index])) return false
  const keys = new Set([...Object.keys(a.assign), ...Object.keys(b.assign)])
  for (const key of keys) if (a.assign[key] !== b.assign[key]) return false
  return true
}

/** Left normal of the increasing-station tangent. It is the existing East direction. */
export function leftNormal(tangent: Xy | null | undefined): Xy | null {
  if (!tangent || !Number.isFinite(tangent.x) || !Number.isFinite(tangent.y)) return null
  const length = Math.hypot(tangent.x, tangent.y)
  if (!(length > 0)) return null
  return { x: -tangent.y / length, y: tangent.x / length }
}

export function offsetByNormal(center: Xy, normal: Xy, eastOffset: number, westOffset: number) {
  return {
    east: { x: center.x + normal.x * eastOffset, y: center.y + normal.y * eastOffset },
    west: { x: center.x - normal.x * westOffset, y: center.y - normal.y * westOffset },
  }
}

export function referenceAssignmentErrors(references: CastingReferences | null | undefined, ids: string[], labels: string[]) {
  const stored = readReferences(references)
  const known = new Set(ids)
  const first = new Set(stored.first.filter((id) => known.has(id)))
  const messages: string[] = []
  if (stored.first.some((id) => !known.has(id))) {
    messages.push("A First reference no longer matches a segment node. Select it again.")
  }
  for (const [nodeId, refId] of Object.entries(stored.assign)) {
    if (!known.has(nodeId) || first.has(nodeId)) continue
    if (known.has(refId) && stored.first.includes(refId)) continue
    const label = labels[ids.indexOf(nodeId)] || "a segment node"
    messages.push(`Reassign the reference for ${label}. Its previous reference is no longer a First node.`)
  }
  return messages
}

/** Keep surviving node ids when a segment row is deleted. A deleted reference is not pointed at another node. */
export function remapReferencesAfterDelete(references: CastingReferences | null | undefined, removedIndex: number, segmentCount: number) {
  const stored = readReferences(references)
  const mapId = (id: string) => {
    if (id.endsWith("#final")) return id
    const hash = id.lastIndexOf("#")
    if (hash < 0) return id
    const index = Number(id.slice(hash + 1))
    if (!Number.isFinite(index)) return id
    if (index === removedIndex) return ""
    if (index > removedIndex && index < segmentCount) return `${id.slice(0, hash + 1)}${index - 1}`
    return id
  }
  const first = stored.first.map(mapId).filter(Boolean)
  const assign: Record<string, string> = {}
  for (const [key, value] of Object.entries(stored.assign)) {
    const nextKey = mapId(key)
    if (!nextKey) continue
    const nextValue = mapId(value)
    assign[nextKey] = nextValue || `missing:${value}`
  }
  return { first, assign }
}

type Resolved = { normal: Xy | null; oriented: boolean; first: boolean }

function resolveNormals(geom: unknown, joints: Sample[], ids: string[], references: CastingReferences): Resolved[] {
  const first = new Set(references.first)
  const own = joints.map((joint) => leftNormal(alignmentTangent(geom, Number(joint.station))))
  return joints.map((_, index) => {
    const id = ids[index] || ""
    if (first.has(id)) return { normal: own[index], oriented: true, first: true }
    const target = references.assign[id]
    const refIndex = target ? ids.indexOf(target) : -1
    if (target && first.has(target) && refIndex >= 0 && own[refIndex]) {
      return { normal: own[refIndex], oriented: true, first: false }
    }
    return { normal: own[index], oriented: false, first: false }
  })
}

/**
 * Replace East/West with the casting-reference orientation.
 * Centers, stations, and Z stay on the Method B layout.
 * An empty configuration returns the alignment offsets unchanged.
 */
export function applyCastingReferences<T extends OrientedLayout>(options: {
  layout: T
  geom: unknown
  references: CastingReferences | null | undefined
  ids: string[]
  eastOffset: number
  westOffset: number
}): T {
  const references = readReferences(options.references)
  if (!references.first.length && !Object.keys(references.assign).length) return options.layout
  const eastOffset = Number(options.eastOffset)
  const westOffset = Number(options.westOffset)
  if (!Number.isFinite(eastOffset) || !Number.isFinite(westOffset)) return options.layout
  const source = options.layout
  const joints = (source.joints || []).map((joint) => ({ ...joint }))
  if (!joints.length) return options.layout
  const resolved = resolveNormals(options.geom, joints, options.ids, references)
  joints.forEach((joint, index) => {
    const item = resolved[index]
    joint.alignmentEast = joint.east ?? null
    joint.alignmentWest = joint.west ?? null
    joint.normal = item?.normal ?? null
    joint.first = Boolean(item?.first)
    if (!item?.oriented || !item.normal || !joint.center) return
    if (!Number.isFinite(joint.center.x) || !Number.isFinite(joint.center.y)) return
    const shifted = offsetByNormal(joint.center, item.normal, eastOffset, westOffset)
    joint.east = shifted.east
    joint.west = shifted.west
  })
  const segments = (source.segments || []).map((segment, index) => {
    const outline = (segment.outline || []).map((sample) => ({ ...sample }))
    const start = joints[index]
    const end = joints[index + 1]
    const startNormal = resolved[index]
    if (!start || !end || !outline.length) return { ...segment, outline }
    for (const sample of outline) {
      const station = Number(sample.station)
      if (Math.abs(station - Number(start.station)) <= 1e-4) {
        sample.east = start.east
        sample.west = start.west
        continue
      }
      if (Math.abs(station - Number(end.station)) <= 1e-4) {
        sample.east = end.east
        sample.west = end.west
        continue
      }
      if (!startNormal?.oriented || !startNormal.normal || !sample.center) continue
      if (!Number.isFinite(sample.center.x) || !Number.isFinite(sample.center.y)) continue
      const shifted = offsetByNormal(sample.center, startNormal.normal, eastOffset, westOffset)
      sample.east = shifted.east
      sample.west = shifted.west
    }
    return { ...segment, outline }
  })
  return { ...source, joints, segments }
}
