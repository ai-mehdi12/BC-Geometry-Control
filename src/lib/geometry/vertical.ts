// @ts-nocheck
/** Vertical profile from PVI rows: station, level, LVC. */

function curveZ(c, station) {
  const x = station - c.bvc
  return c.zBvc + c.g1 * x + ((c.g2 - c.g1) * x * x) / (2 * c.lvc)
}

export function buildProfile(rawPoints) {
  const warnings = []
  const rows = []
  rawPoints.forEach((raw, index) => {
    const station = Number(raw.station)
    const level = Number(raw.level)
    if (!Number.isFinite(station) || !Number.isFinite(level)) return
    rows.push({
      index,
      station,
      level,
      lvc: Math.max(0, Number(raw.lvc) || 0),
    })
  })
  if (rows.length < 2) {
    return {
      samples: [],
      byIndex: new Map(),
      segments: [],
      warnings: ["Enter at least two vertical points."],
      startStation: 0,
      endStation: 0,
    }
  }

  const sorted = [...rows].sort((a, b) => a.station - b.station || a.index - b.index)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].station < sorted[i - 1].station - 1e-8) continue
    if (Math.abs(sorted[i].station - sorted[i - 1].station) < 1e-6) {
      warnings.push(`Two vertical points share station ${sorted[i].station.toFixed(3)}.`)
    }
  }
  const order = rows.map((r) => r.station)
  const sortedOrder = [...order].sort((a, b) => a - b)
  if (order.some((s, i) => Math.abs(s - sortedOrder[i]) > 1e-6)) {
    warnings.push("Vertical stations should increase from the first row to the last.")
  }

  const grades = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const ds = sorted[i + 1].station - sorted[i].station
    grades.push(ds > 1e-9 ? (sorted[i + 1].level - sorted[i].level) / ds : 0)
  }

  const curves = []
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    if (!(p.lvc > 0)) continue
    if (i === 0 || i === sorted.length - 1) {
      warnings.push("LVC on the first or last vertical point is ignored. A curve needs a grade on both sides.")
      continue
    }
    const g1 = grades[i - 1]
    const g2 = grades[i]
    const bvc = p.station - p.lvc / 2
    const evc = p.station + p.lvc / 2
    if (bvc < sorted[0].station - 1e-4 || evc > sorted[sorted.length - 1].station + 1e-4) {
      warnings.push(`The vertical curve at station ${p.station.toFixed(3)} extends past the profile.`)
    }
    const dG = Math.abs(g2 - g1) * 100
    const k = dG > 1e-9 ? p.lvc / dG : null
    if (k == null) warnings.push(`LVC at station ${p.station.toFixed(3)} has no effect because the grades are equal.`)
    const zBvc = p.level + g1 * (bvc - p.station)
    let extreme = null
    const A = g2 - g1
    if (Math.abs(A) > 1e-12) {
      const x = (-g1 * p.lvc) / A
      if (x > 0.05 && x < p.lvc - 0.05) {
        const station = bvc + x
        extreme = { station, level: curveZ({ bvc, zBvc, g1, g2, lvc: p.lvc }, station), kind: A > 0 ? "low" : "high" }
      }
    }
    curves.push({
      index: p.index,
      station: p.station,
      level: p.level,
      lvc: p.lvc,
      g1,
      g2,
      bvc,
      evc,
      zBvc,
      k,
      extreme,
    })
  }
  curves.sort((a, b) => a.bvc - b.bvc)
  for (let i = 1; i < curves.length; i++) {
    if (curves[i].bvc < curves[i - 1].evc - 1e-4) {
      warnings.push(
        `Vertical curves at stations ${curves[i - 1].station.toFixed(3)} and ${curves[i].station.toFixed(3)} overlap.`,
      )
    }
  }

  function tangentLevel(station) {
    if (station <= sorted[0].station) return sorted[0].level
    if (station >= sorted[sorted.length - 1].station) return sorted[sorted.length - 1].level
    for (let i = 0; i < sorted.length - 1; i++) {
      if (station <= sorted[i + 1].station + 1e-9) {
        return sorted[i].level + grades[i] * (station - sorted[i].station)
      }
    }
    return sorted[sorted.length - 1].level
  }

  function elevationAt(station) {
    for (const c of curves) {
      if (station >= c.bvc - 1e-8 && station <= c.evc + 1e-8) return curveZ(c, station)
    }
    return tangentLevel(station)
  }

  const start = sorted[0].station
  const end = sorted[sorted.length - 1].station
  const marks = new Set([start, end])
  for (const p of sorted) marks.add(p.station)
  for (const c of curves) {
    marks.add(c.bvc)
    marks.add(c.evc)
    if (c.extreme) marks.add(c.extreme.station)
  }
  const span = Math.max(end - start, 1)
  const step = span / 400
  for (let s = start; s < end; s += step) marks.add(s)
  const stations = [...marks].filter((s) => s >= start - 1e-8 && s <= end + 1e-8).sort((a, b) => a - b)
  const samples = stations.map((station) => ({ station, level: elevationAt(station) }))

  const segments = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const prevCurve = curves.find((c) => c.index === sorted[i].index)
    const nextCurve = curves.find((c) => c.index === sorted[i + 1].index)
    const s0 = prevCurve ? prevCurve.evc : sorted[i].station
    const s1 = nextCurve ? nextCurve.bvc : sorted[i + 1].station
    segments.push({
      grade: grades[i],
      s0,
      s1,
      mid: (Math.max(s0, sorted[i].station) + Math.min(s1, sorted[i + 1].station)) / 2,
    })
  }

  const byIndex = new Map()
  for (const p of sorted) {
    const curve = curves.find((c) => c.index === p.index)
    const next = sorted.find((s) => s.station > p.station + 1e-9)
    let gradeOut = null
    if (next) {
      const ds = next.station - p.station
      gradeOut = ds > 1e-9 ? (next.level - p.level) / ds : 0
    }
    byIndex.set(p.index, {
      gradeOut,
      k: curve ? curve.k : null,
      bvc: curve ? curve.bvc : null,
      evc: curve ? curve.evc : null,
      lvc: p.lvc,
    })
  }

  return {
    samples,
    byIndex,
    segments,
    curves,
    warnings,
    startStation: start,
    endStation: end,
    elevationAt,
    tangentLevel,
  }
}
