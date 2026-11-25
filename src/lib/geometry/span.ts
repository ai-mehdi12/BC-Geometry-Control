// @ts-nocheck
/** Pier stations measured from the first plan point. */

import { pointAtStation } from "./horizontal"

function directionAt(geom, station) {
  const length = geom.length
  const probe = Math.min(0.5, Math.max(length * 0.01, 1e-4))
  const s0 = Math.min(Math.max(station, 0), length)
  let a = pointAtStation(geom, Math.max(0, s0 - probe))
  let b = pointAtStation(geom, Math.min(length, s0 + probe))
  if (!a || !b || Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) {
    a = pointAtStation(geom, 0)
    b = pointAtStation(geom, length)
  }
  const mag = Math.hypot(b.x - a.x, b.y - a.y) || 1
  return { x: (b.x - a.x) / mag, y: (b.y - a.y) / mag }
}

/** Unit tangent of increasing station. The same probe as the control-point offset. */
export function alignmentTangent(geom, station) {
  if (!geom?.elements?.length || !Number.isFinite(Number(station))) return null
  return directionAt(geom, Number(station))
}

/** Point on the plan at a station. A station outside the drawing continues on the end tangent. Offset is metres to the left of increasing station. */
export function placeOnAlignment(geom, station, offset = 0) {
  if (!geom?.elements?.length) return null
  const length = geom.length
  let along = 0
  let s = station
  if (s < 0) {
    along = s
    s = 0
  } else if (s > length) {
    along = s - length
    s = length
  }
  const p = pointAtStation(geom, s)
  if (!p) return null
  const dir = directionAt(geom, s)
  return {
    x: p.x + dir.x * along - dir.y * offset,
    y: p.y + dir.y * along + dir.x * offset,
  }
}

/**
 * Span-length input: the first pier is `dist` metres after the first plan point,
 * and each later pier adds the previous span length.
 * Kilometerage input: chainage is typed and the span is the difference.
 */
export function layoutSpans({ piers, input, ip1, dist, offset, geom, profile }) {
  const rows = (piers || []).map((p) => ({
    name: String(p.name ?? ""),
    span: Number(p.span) || 0,
    km: Number(p.km) || 0,
  }))
  const warnings = []
  let nextDist = Number(dist) || 0
  const origin = Number(ip1) || 0

  if (input === "km") {
    for (let i = 0; i < rows.length; i++) {
      const next = rows[i + 1]
      rows[i].span = next ? next.km - rows[i].km : 0
      rows[i].station = rows[i].km - origin
    }
    if (rows.length) nextDist = rows[0].station
  } else {
    let station = nextDist
    for (const row of rows) {
      row.station = station
      row.km = origin + station
      station += row.span
    }
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const label = row.name || `Pier ${i + 1}`
    if (i < rows.length - 1 && row.span < -1e-6) warnings.push(`Span after ${label} is negative.`)
    if (geom && row.station < -1e-4) warnings.push(`${label} is before the start of the plan.`)
    if (geom && row.station > geom.length + 1e-4) warnings.push(`${label} is past the end of the plan.`)
    const placed = placeOnAlignment(geom, row.station, Number(offset) || 0)
    row.x = placed?.x ?? null
    row.y = placed?.y ?? null
    row.level = profile?.elevationAt ? profile.elevationAt(row.station) : null
  }

  return { piers: rows, dist: nextDist, warnings }
}
