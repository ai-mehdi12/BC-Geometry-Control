import { placeOnAlignment } from "./span"

const LENGTH_TOLERANCE = 1e-3

export type MethodBSegment = {
  label?: string
  length?: number
}

export type MethodBPier = {
  name?: string
  station?: number
  km?: number
}

export type MethodBNode = {
  label: string
  x: number
  length: number | null
}

/**
 * Local X of each boundary node, measured from the starting pier.
 * X_1 = gap. X_i = sum of lengths before segment i. X_{N+1} = total length − gap.
 */
export function methodBLocalX(lengths: number[], gap: number): number[] {
  const n = lengths.length
  if (!n) return []
  const g = Number(gap) || 0
  const xs = [g]
  let acc = 0
  for (let i = 0; i < n - 1; i++) {
    acc += Number(lengths[i]) || 0
    xs.push(acc)
  }
  const total = lengths.reduce((sum, length) => sum + (Number(length) || 0), 0)
  xs.push(total - g)
  return xs
}

export function finalBoundaryLabel(lastLabel: string) {
  const text = String(lastLabel || "").trim()
  return text ? `${text}+1` : "+1"
}

/** Empty custom text keeps the generated `{last}+1` label. The X coordinate is not involved. */
export function displayedFinalLabel(lastLabel: string, custom?: string | null) {
  const text = String(custom || "").trim()
  return text || finalBoundaryLabel(lastLabel)
}

/** Stable BCM id from the first and last pier of the four-pier frame. Not the dropdown index. */
export function bcmStorageKey(startName: string, endName: string) {
  const start = String(startName || "").trim() || "start"
  const end = String(endName || "").trim() || "end"
  return `${start}::${end}`
}

/** Stable node id. The final node keeps `#final` so a renamed label stays the same node. */
export function nodeStorageId(bcmKey: string, index: number, nodeCount: number) {
  if (nodeCount > 0 && index === nodeCount - 1) return `${bcmKey}#final`
  return `${bcmKey}#${index}`
}

/** Approved End Gap for one BCM. A missing value is the unapproved default, 0. */
export function groupEndGap(group: { endGap?: number | null } | null | undefined) {
  if (group && group.endGap != null && Number.isFinite(Number(group.endGap))) return Number(group.endGap)
  return 0
}

export function methodBNodes(segments: MethodBSegment[], gap: number, finalLabel?: string): MethodBNode[] {
  const lengths = segments.map((segment) => Number(segment.length) || 0)
  const xs = methodBLocalX(lengths, gap)
  const nodes: MethodBNode[] = segments.map((segment, index) => ({
    label: String(segment.label ?? ""),
    x: xs[index] ?? 0,
    length: lengths[index] ?? 0,
  }))
  if (segments.length) {
    nodes.push({
      label: displayedFinalLabel(String(segments[segments.length - 1]?.label ?? ""), finalLabel),
      x: xs[xs.length - 1] ?? 0,
      length: null,
    })
  }
  return nodes
}

export function methodBWarnings(lengths: number[], gap: number, bcmLength: number, xs: number[]) {
  const warnings: string[] = []
  if (!(Number(gap) >= 0)) warnings.push("End Gap must be zero or positive.")
  const sum = lengths.reduce((total, length) => total + (Number(length) || 0), 0)
  const delta = sum - bcmLength
  if (Number.isFinite(bcmLength) && Math.abs(delta) > LENGTH_TOLERANCE) {
    warnings.push(
      `Segment lengths sum to ${sum.toFixed(3)} m, BCM length is ${bcmLength.toFixed(3)} m, discrepancy ${delta.toFixed(3)} m.`,
    )
  }
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] + 1e-6 < xs[i - 1]) warnings.push(`Local X is out of order at node ${i + 1}.`)
  }
  if (Number.isFinite(bcmLength)) {
    for (const x of xs) {
      if (x < -LENGTH_TOLERANCE || x > bcmLength + LENGTH_TOLERANCE) {
        warnings.push(`Local X ${x.toFixed(3)} m is outside the BCM from 0 to ${bcmLength.toFixed(3)} m.`)
      }
    }
  }
  return warnings
}

function pointAt(geom: unknown, profile: { elevationAt?: (station: number) => number } | null, station: number, offset: number) {
  const center = geom ? placeOnAlignment(geom, station, 0) : null
  const east = geom ? placeOnAlignment(geom, station, offset) : null
  const west = geom ? placeOnAlignment(geom, station, -offset) : null
  const z = profile?.elevationAt ? profile.elevationAt(station) : null
  return { station, center, east, west, z }
}

function outlineOf(geom: unknown, profile: { elevationAt?: (station: number) => number } | null, stationA: number, stationB: number, offset: number) {
  const station0 = Math.min(stationA, stationB)
  const station1 = Math.max(stationA, stationB)
  const length = station1 - station0
  if (!(length > 1e-6) || !geom) return []
  const count = Math.min(200, Math.max(1, Math.ceil(length)))
  const samples = []
  for (let i = 0; i <= count; i++) {
    const station = station0 + (length * i) / count
    const point = pointAt(geom, profile, station, offset)
    if (!point.center || !point.east || !point.west) return []
    samples.push(point)
  }
  return samples
}

/**
 * Segment-tab layout. Local X follows Method B. Chainage is s0 + d·X, where d follows
 * the pier order of this group (+1 when chainage increases toward the last pier).
 * The gap is already inside X and is not applied again.
 */
export function layoutMethodB({
  piers,
  gap,
  segments,
  offset,
  geom,
  profile,
  finalLabel,
}: {
  piers: MethodBPier[]
  gap: number
  segments: MethodBSegment[]
  offset?: number
  geom?: unknown
  profile?: { elevationAt?: (station: number) => number } | null
  finalLabel?: string
}) {
  const rows = (piers || []).map((pier, index) => ({
    name: String(pier.name ?? `P${index + 1}`),
    station: Number(pier.station) || 0,
    km: Number(pier.km) || 0,
  }))
  const first = rows[0]
  const last = rows[rows.length - 1]
  const s0 = first?.station ?? 0
  const sLast = last?.station ?? s0
  const direction: 1 | -1 = sLast >= s0 ? 1 : -1
  const bcmLength = Math.abs(sLast - s0)
  const lengths = (segments || []).map((segment) => Number(segment.length) || 0)
  const localX = methodBLocalX(lengths, gap)
  const stations = localX.map((x) => s0 + direction * x)
  const side = Number(offset) || 0
  const placed = (segments || []).map((segment, index) => {
    const station0 = stations[index] ?? s0
    const station1 = stations[index + 1] ?? station0
    return {
      label: String(segment.label ?? ""),
      length: lengths[index] ?? 0,
      station0,
      station1,
      pierName: "",
      firstCast: false,
      outline: outlineOf(geom, profile ?? null, station0, station1, side),
    }
  })
  const joints = stations.map((station) => pointAt(geom, profile ?? null, station, side))
  const pierCoords = rows.map((pier) => {
    const center = geom ? placeOnAlignment(geom, pier.station, 0) : null
    return {
      name: pier.name,
      station: pier.station,
      km: pier.km,
      x: center?.x ?? null,
      y: center?.y ?? null,
      z: profile?.elevationAt ? profile.elevationAt(pier.station) : null,
    }
  })
  const notes: string[] = []
  if (!geom) notes.push("Apply the alignment to calculate coordinates.")
  const sum = lengths.reduce((total, length) => total + length, 0)
  return {
    bcmLength,
    direction,
    startStation: stations[0] ?? s0,
    endStation: stations[stations.length - 1] ?? sLast,
    sum,
    discrepancy: sum - bcmLength,
    localX,
    nodes: methodBNodes(segments || [], gap, finalLabel),
    segments: placed,
    joints,
    piers: pierCoords,
    warnings: methodBWarnings(lengths, gap, bcmLength, localX),
    notes,
  }
}
