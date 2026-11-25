// @ts-nocheck
/** Balanced-cantilever segments along the span piers.

BCM length is the girder from the first pier to the last pier, minus the gaps at those two end piers.
Intermediate piers have no gap. The segment that contains an intermediate pier is the pier segment and is cast first.
Segment lengths are whatever the user typed. They are not made equal.
*/

import { placeOnAlignment } from "./span"

function roundMm(value) {
  return Math.round((value + Number.EPSILON) * 1000) / 1000
}

/** One balanced cantilever uses four consecutive piers. Gaps apply only when that end is an end pier of the whole bridge. */
export function bcmFrame(piers, group = 0, gapStart = 0, gapEnd = 0) {
  const rows = piers || []
  const last = Math.max(0, rows.length - 1)
  const start = Math.min(Math.max(0, Number(group) || 0), last)
  const frame = rows.slice(start, start + 4)
  const frameEnd = start + frame.length - 1
  return {
    piers: frame,
    gapStart: start === 0 ? Number(gapStart) || 0 : 0,
    gapEnd: frameEnd >= last ? Number(gapEnd) || 0 : 0,
  }
}

function holdsPier(segment, station, isLast) {
  if (!(segment.length > 1e-6)) return false
  if (station < segment.station0 - 1e-4) return false
  if (isLast) return station <= segment.station1 + 1e-4
  return station < segment.station1 - 1e-4
}

/**
 * Starter lengths for a new segment list. One pier segment is centered on each
 * intermediate pier. The pieces between them keep whatever length is left.
 */
export function seedSegments(piers, gapStart = 0, gapEnd = 0, pierLength = 2.5) {
  const stations = (piers || []).map((pier) => Number(pier.station) || 0)
  if (stations.length < 2) return [{ label: "S01", length: 0 }]
  const start = stations[0] + (Number(gapStart) || 0)
  const end = stations[stations.length - 1] - (Number(gapEnd) || 0)
  const total = end - start
  if (!(total > 1e-6)) return [{ label: "S01", length: 0 }]

  const centers = stations
    .slice(1, -1)
    .map((station) => station - start)
    .filter((station) => station > 1e-4 && station < total - 1e-4)
    .sort((a, b) => a - b)

  const pieces = []
  let cursor = 0
  for (let i = 0; i < centers.length; i++) {
    const next = i + 1 < centers.length ? centers[i + 1] : null
    const rightBound = next == null ? total : (centers[i] + next) / 2
    const half = Math.max(0, Math.min((Number(pierLength) || 0) / 2, centers[i] - cursor, rightBound - centers[i]))
    const open = centers[i] - half
    const close = centers[i] + half
    if (open - cursor > 1e-4) pieces.push(open - cursor)
    if (close - open > 1e-4) pieces.push(close - open)
    cursor = close
  }
  if (total - cursor > 1e-4) pieces.push(total - cursor)
  if (!pieces.length) pieces.push(total)

  const rounded = pieces.map((length) => roundMm(length))
  const head = rounded.slice(0, -1).reduce((sum, length) => sum + length, 0)
  rounded[rounded.length - 1] = roundMm(total - head)
  return rounded.map((length, index) => ({
    label: `S${String(index + 1).padStart(2, "0")}`,
    length,
  }))
}

function pointAt(geom, profile, station, offset) {
  const center = geom ? placeOnAlignment(geom, station, 0) : null
  const east = geom ? placeOnAlignment(geom, station, offset) : null
  const west = geom ? placeOnAlignment(geom, station, -offset) : null
  const z = profile?.elevationAt ? profile.elevationAt(station) : null
  return { station, center, east, west, z }
}

function outlineOf(geom, profile, station0, station1, offset) {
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
 * Place typed segment lengths from the girder start. East is to the left of
 * increasing station, west is to the right, both by the control-point offset.
 * X and Y are centerline plan coordinates. Z is the profile elevation.
 */
export function layoutSegments({ piers, gapStart, gapEnd, segments, offset, geom, profile }) {
  const rows = (piers || []).map((pier, index) => ({
    name: String(pier.name ?? `P${index + 1}`),
    station: Number(pier.station) || 0,
  }))
  const warnings = []
  const notes = []
  const first = rows[0]
  const last = rows[rows.length - 1]
  const startStation = (first?.station ?? 0) + (Number(gapStart) || 0)
  const endStation = (last?.station ?? 0) - (Number(gapEnd) || 0)
  const bcmLength = endStation - startStation
  const intermediate = rows.slice(1, -1)

  if (rows.length < 2) warnings.push("The span needs the end piers before segments can be placed.")
  if (rows.length !== 4) {
    notes.push(`${rows.length} piers. Four piers place pier segments on the two intermediate piers.`)
  }
  if (!(bcmLength > 1e-6)) warnings.push("BCM length is not positive. Check the pier order and the end gaps.")
  if (!geom) notes.push("Apply the alignment to calculate coordinates.")

  let cursor = startStation
  const placed = (segments || []).map((segment) => {
    const length = Number(segment.length) || 0
    const station0 = cursor
    const station1 = cursor + length
    cursor = station1
    return {
      label: String(segment.label ?? ""),
      length,
      station0,
      station1,
      pierName: "",
      firstCast: false,
      outline: outlineOf(geom, profile, station0, station1, Number(offset) || 0),
    }
  })

  for (const segment of placed) {
    if (segment.length < -1e-6) warnings.push(`Segment ${segment.label || "length"} is negative.`)
  }
  intermediate.forEach((pier) => {
    const index = placed.findIndex((segment, i) => holdsPier(segment, pier.station, i === placed.length - 1))
    if (index < 0) {
      warnings.push(`${pier.name} is not inside a segment.`)
      return
    }
    const names = placed[index].pierName ? placed[index].pierName.split(", ") : []
    names.push(pier.name)
    placed[index].pierName = names.join(", ")
    placed[index].firstCast = true
  })

  const sum = placed.reduce((total, segment) => total + segment.length, 0)
  if (placed.length && Number.isFinite(bcmLength) && Math.abs(sum - bcmLength) > 1e-3) {
    warnings.push(`Segment lengths sum to ${sum.toFixed(3)} m, BCM length is ${bcmLength.toFixed(3)} m.`)
  }

  const side = Number(offset) || 0
  const joints = []
  if (placed.length) {
    joints.push(pointAt(geom, profile, placed[0].station0, side))
    for (const segment of placed) joints.push(pointAt(geom, profile, segment.station1, side))
  }

  const pierCoords = rows.map((pier) => {
    const center = geom ? placeOnAlignment(geom, pier.station, 0) : null
    return {
      name: pier.name,
      station: pier.station,
      x: center?.x ?? null,
      y: center?.y ?? null,
      z: profile?.elevationAt ? profile.elevationAt(pier.station) : null,
    }
  })

  return {
    bcmLength,
    startStation,
    endStation,
    sum,
    segments: placed,
    joints,
    piers: pierCoords,
    warnings,
    notes,
  }
}
