// @ts-nocheck
/** Read LINE, ARC, and LWPOLYLINE entities and turn them into intersection points. */

export const ALIGNMENT_LAYER = "geocon"

function near(a, b, tol) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tol
}

function arcFromBulge(s, e, bulge) {
  const theta = 4 * Math.atan(bulge)
  const dx = e.x - s.x
  const dy = e.y - s.y
  const chord = Math.hypot(dx, dy)
  if (chord < 1e-9 || Math.abs(theta) < 1e-10) return { kind: "line", a: s, b: e }
  const r = Math.abs(chord / (2 * Math.sin(theta / 2)))
  const mx = (s.x + e.x) / 2
  const my = (s.y + e.y) / 2
  const lx = -dy / chord
  const ly = dx / chord
  const dist = Math.sqrt(Math.max(r * r - (chord / 2) * (chord / 2), 0))
  const minor = Math.abs(bulge) <= 1
  const sign = Math.sign(bulge) || 1
  const dir = sign * (minor ? 1 : -1)
  const center = { x: mx + lx * dir * dist, y: my + ly * dir * dist }
  const a0 = Math.atan2(s.y - center.y, s.x - center.x)
  return { kind: "arc", a: s, b: e, center, r, a0, sweep: theta }
}

function arcFromAngles(center, r, startDeg, endDeg) {
  const a0 = (startDeg * Math.PI) / 180
  let sweep = ((endDeg - startDeg) * Math.PI) / 180
  while (sweep <= 1e-12) sweep += Math.PI * 2
  if (sweep > Math.PI * 2 - 1e-8) return null
  const a = { x: center.x + r * Math.cos(a0), y: center.y + r * Math.sin(a0) }
  const a1 = a0 + sweep
  const b = { x: center.x + r * Math.cos(a1), y: center.y + r * Math.sin(a1) }
  return { kind: "arc", a, b, center, r, a0, sweep }
}

function explodeVertices(vertices, closed) {
  const segs = []
  const n = vertices.length
  const count = closed ? n : n - 1
  for (let i = 0; i < count; i++) {
    const v = vertices[i]
    const w = vertices[(i + 1) % n]
    const bulge = v.bulge || 0
    if (Math.abs(bulge) < 1e-12) segs.push({ kind: "line", a: { x: v.x, y: v.y }, b: { x: w.x, y: w.y } })
    else segs.push(arcFromBulge({ x: v.x, y: v.y }, { x: w.x, y: w.y }, bulge))
  }
  return segs
}

function parsePairs(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  const pairs = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10)
    if (!Number.isFinite(code)) continue
    pairs.push({ code, value: lines[i + 1].trim() })
  }
  return pairs
}

function readEntities(pairs) {
  const hasEntitiesSection = pairs.some((p) => p.code === 2 && p.value === "ENTITIES")
  let section = ""
  let inEntities = !hasEntitiesSection
  const entities = []
  let cur = null
  let poly = null

  const pushVertex = () => {
    if (cur && cur.type === "VERTEX" && poly && cur.x != null) {
      poly.verts.push({ x: cur.x, y: cur.y || 0, bulge: cur.bulge || 0 })
    }
  }

  const flush = () => {
    pushVertex()
    if (!cur || cur.type === "VERTEX") {
      cur = null
      return
    }
    if (cur.type === "LINE" && cur.x0 != null && cur.x1 != null) {
      entities.push({
        layer: cur.layer || "0",
        seg: { kind: "line", a: { x: cur.x0, y: cur.y0 || 0 }, b: { x: cur.x1, y: cur.y1 || 0 } },
      })
    } else if (cur.type === "ARC" && cur.cx != null && cur.r > 0 && cur.a0 != null && cur.a1 != null) {
      const seg = arcFromAngles({ x: cur.cx, y: cur.cy || 0 }, cur.r, cur.a0, cur.a1)
      if (seg) entities.push({ layer: cur.layer || "0", seg })
    } else if (cur.type === "LWPOLYLINE" && cur.verts && cur.verts.length >= 2) {
      for (const seg of explodeVertices(cur.verts, (cur.flag & 1) === 1)) {
        entities.push({ layer: cur.layer || "0", seg })
      }
    } else if (cur.type === "CIRCLE") {
      entities.push({ layer: cur.layer || "0", skipped: "circle" })
    } else if (cur.type === "INSERT") {
      entities.push({ layer: cur.layer || "0", skipped: "block" })
    }
    cur = null
  }

  for (const { code, value } of pairs) {
    if (code === 0 && value === "SECTION") {
      section = ""
      continue
    }
    if (code === 0 && value === "ENDSEC") {
      inEntities = false
      flush()
      if (poly) poly = null
      continue
    }
    if (code === 2 && section === "" && !inEntities) {
      section = value
      inEntities = value === "ENTITIES"
      continue
    }
    if (!inEntities && section !== "ENTITIES") {
      if (code === 2 && value === "ENTITIES") inEntities = true
      if (!inEntities) continue
    }
    if (!inEntities) continue

    if (code === 0) {
      flush()
      if (poly && (value === "SEQEND" || value !== "VERTEX")) {
        if (poly.verts.length >= 2) {
          for (const seg of explodeVertices(poly.verts, (poly.flag & 1) === 1)) {
            entities.push({ layer: poly.layer || "0", seg })
          }
        }
        poly = null
      }
      if (value === "POLYLINE") {
        poly = { layer: "0", flag: 0, verts: [] }
        cur = null
        continue
      }
      if (value === "VERTEX" && poly) {
        cur = { type: "VERTEX", x: null, y: 0, bulge: 0 }
        continue
      }
      if (value === "SEQEND") continue
      if (value === "LINE" || value === "ARC" || value === "LWPOLYLINE" || value === "CIRCLE" || value === "INSERT") {
        cur = { type: value, layer: "0", verts: value === "LWPOLYLINE" ? [] : undefined, flag: 0 }
      }
      continue
    }
    if (poly && !cur) {
      if (code === 8) poly.layer = value
      if (code === 70) poly.flag = Number(value) || 0
      continue
    }
    if (!cur) continue
    if (code === 8) {
      cur.layer = value
      continue
    }
    if (cur.type === "LINE") {
      if (code === 10) cur.x0 = Number(value)
      if (code === 20) cur.y0 = Number(value)
      if (code === 11) cur.x1 = Number(value)
      if (code === 21) cur.y1 = Number(value)
    } else if (cur.type === "ARC") {
      if (code === 10) cur.cx = Number(value)
      if (code === 20) cur.cy = Number(value)
      if (code === 40) cur.r = Number(value)
      if (code === 50) cur.a0 = Number(value)
      if (code === 51) cur.a1 = Number(value)
    } else if (cur.type === "LWPOLYLINE") {
      if (code === 70) cur.flag = Number(value) || 0
      if (code === 10) cur.verts.push({ x: Number(value), y: 0, bulge: 0 })
      if (code === 20 && cur.verts.length) cur.verts[cur.verts.length - 1].y = Number(value)
      if (code === 42 && cur.verts.length) cur.verts[cur.verts.length - 1].bulge = Number(value)
    } else if (cur.type === "VERTEX") {
      if (code === 10) cur.x = Number(value)
      if (code === 20) cur.y = Number(value)
      if (code === 42) cur.bulge = Number(value)
    }
  }
  flush()
  if (poly && poly.verts.length >= 2) {
    for (const seg of explodeVertices(poly.verts, (poly.flag & 1) === 1)) {
      entities.push({ layer: poly.layer || "0", seg })
    }
  }
  return entities
}

function reverseSeg(s) {
  if (s.kind === "line") return { kind: "line", a: s.b, b: s.a }
  return { kind: "arc", a: s.b, b: s.a, center: s.center, r: s.r, a0: s.a0 + s.sweep, sweep: -s.sweep }
}

function chainSegments(segs) {
  const tolerances = [0.001, 0.01, 0.1, 1]
  let best = []
  let usedTol = tolerances[0]
  for (const tol of tolerances) {
    const pool = segs.map((s) => ({ ...s }))
    let longest = []
    while (pool.length) {
      const chain = [pool.shift()]
      let grew = true
      while (grew) {
        grew = false
        for (let i = 0; i < pool.length; i++) {
          const s = pool[i]
          const end = chain[chain.length - 1].b
          const start = chain[0].a
          let next = null
          let where = "back"
          if (near(s.a, end, tol)) next = s
          else if (near(s.b, end, tol)) next = reverseSeg(s)
          else if (near(s.b, start, tol)) {
            next = s
            where = "front"
          } else if (near(s.a, start, tol)) {
            next = reverseSeg(s)
            where = "front"
          }
          if (!next) continue
          if (where === "back") chain.push(next)
          else chain.unshift(next)
          pool.splice(i, 1)
          grew = true
          break
        }
      }
      const len = chain.reduce((sum, s) => sum + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0)
      const bestLen = longest.reduce((sum, s) => sum + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0)
      if (len > bestLen) longest = chain
    }
    best = longest
    usedTol = tol
    if (poolWasFullyUsed(segs, longest, tol)) break
  }
  return { chain: best, tolerance: usedTol }
}

function poolWasFullyUsed(segs, chain, tol) {
  if (chain.length === segs.length) return true
  if (!chain.length) return false
  const leftover = segs.length - chain.length
  return leftover === 0
}

function tangentAt(seg, t) {
  const ang = seg.a0 + seg.sweep * t
  const sgn = seg.sweep >= 0 ? 1 : -1
  return { x: sgn * -Math.sin(ang), y: sgn * Math.cos(ang) }
}

function lineIntersect(p, dp, q, dq) {
  const det = dp.x * dq.y - dp.y * dq.x
  if (Math.abs(det) < 1e-12) return null
  const t = ((q.x - p.x) * dq.y - (q.y - p.y) * dq.x) / det
  return { x: p.x + t * dp.x, y: p.y + t * dp.y }
}

function breakPoints(chain) {
  const clean = (n) => {
    const rounded = Math.round(n * 1e6) / 1e6
    return rounded === 0 ? 0 : rounded
  }
  const points = []
  const push = (x, y, extra: any = {}) => {
    x = clean(x)
    y = clean(y)
    const last = points[points.length - 1]
    if (last && Math.hypot(last.x - x, last.y - y) < 1e-4) {
      if (extra.r > 0) Object.assign(last, extra, { x: last.x, y: last.y })
      return
    }
    points.push({ x, y, r: 0, cx: 0, cy: 0, sweep: 0, l1: 0, l2: 0, ...extra })
  }
  push(chain[0].a.x, chain[0].a.y)
  for (const seg of chain) {
    if (seg.kind === "arc") {
      push(seg.b.x, seg.b.y, {
        r: snapRadius(seg.r),
        cx: clean(seg.center.x),
        cy: clean(seg.center.y),
        sweep: seg.sweep,
      })
    } else {
      push(seg.b.x, seg.b.y)
    }
  }
  return points
}

function snapRadius(r) {
  const milli = Math.round(r * 1e3) / 1e3
  if (Math.abs(r - milli) <= 5e-4) return milli
  return Math.round(r * 1e6) / 1e6
}

function centerlineOf(chain) {
  const pts = [{ x: chain[0].a.x, y: chain[0].a.y, s: 0 }]
  const arcs = []
  let s = 0
  for (const seg of chain) {
    const len = seg.kind === "arc" ? Math.abs(seg.r * seg.sweep) : Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y)
    if (seg.kind === "arc") arcs.push({ i0: pts.length - 1, i1: pts.length, r: seg.r, seg })
    s += len
    pts.push({ x: seg.b.x, y: seg.b.y, s })
  }
  return { pts, arcs }
}

function headingOf(pts, i) {
  return Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x)
}

function curvatureOf(pts) {
  const k = new Array(pts.length).fill(0)
  for (let i = 1; i < pts.length - 1; i++) {
    let turn = headingOf(pts, i) - headingOf(pts, i - 1)
    while (turn > Math.PI) turn -= Math.PI * 2
    while (turn < -Math.PI) turn += Math.PI * 2
    const ds = (pts[i + 1].s - pts[i - 1].s) / 2
    k[i] = ds > 1e-9 ? turn / ds : 0
  }
  return k
}

function flattestVertex(k, start, end) {
  let best = -1
  let bestK = Infinity
  for (let i = start; i <= end; i++) {
    if (i <= 0 || i >= k.length - 1) continue
    const kk = Math.abs(k[i])
    if (kk < bestK) {
      bestK = kk
      best = i
    }
  }
  return best
}

function headingDelta(a, b) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/** One intersection point per circular arc, with clothoid lengths read from the centerline. */
function designPoints(chain) {
  const { pts, arcs } = centerlineOf(chain)
  if (!arcs.length || pts.length < 3) return null
  const k = curvatureOf(pts)
  const clean = (n) => {
    const rounded = Math.round(n * 1e6) / 1e6
    return rounded === 0 ? 0 : rounded
  }
  const bounds = [0, ...arcs.flatMap((arc) => [arc.i0, arc.i1]), pts.length - 1]
  const out = [{ x: clean(pts[0].x), y: clean(pts[0].y), r: 0, l1: 0, l2: 0 }]
  for (let n = 0; n < arcs.length; n++) {
    const arc = arcs[n]
    const before = flattestVertex(k, bounds[n * 2] + 1, arc.i0 - 1)
    const after = flattestVertex(k, arc.i1 + 1, bounds[n * 2 + 3] - 1)
    const inIndex = before >= 0 ? before : arc.i0 - 1
    const outIndex = after >= 0 ? after : arc.i1
    if (inIndex < 0 || outIndex > pts.length - 2) return null
    const inHeading = headingOf(pts, inIndex)
    const outHeading = headingOf(pts, outIndex)
    const startHeading = Math.atan2(tangentAt(arc.seg, 0).y, tangentAt(arc.seg, 0).x)
    const endHeading = Math.atan2(tangentAt(arc.seg, 1).y, tangentAt(arc.seg, 1).x)
    const l1 = Math.max(0, Math.round(Math.abs(2 * arc.r * headingDelta(inHeading, startHeading)) * 1000) / 1000)
    const l2 = Math.max(0, Math.round(Math.abs(2 * arc.r * headingDelta(outHeading, endHeading)) * 1000) / 1000)
    const hit = lineIntersect(
      before >= 0 ? pts[before] : pts[arc.i0],
      { x: Math.cos(inHeading), y: Math.sin(inHeading) },
      after >= 0 ? pts[after] : pts[arc.i1],
      { x: Math.cos(outHeading), y: Math.sin(outHeading) },
    )
    if (!hit) return null
    out.push({ x: clean(hit.x), y: clean(hit.y), r: snapRadius(arc.r), l1, l2 })
  }
  const end = pts[pts.length - 1]
  out.push({ x: clean(end.x), y: clean(end.y), r: 0, l1: 0, l2: 0 })
  return out.length >= 2 ? out : null
}

function deriveIps(chain) {
  const ips = []
  const clean = (n) => {
    const rounded = Math.round(n * 1e6) / 1e6
    return rounded === 0 ? 0 : rounded
  }
  const push = (x, y, r) => {
    x = clean(x)
    y = clean(y)
    const last = ips[ips.length - 1]
    if (last && Math.hypot(last.x - x, last.y - y) < 1e-4) {
      if (r > 0) last.r = r
      return
    }
    ips.push({ x, y, r, l1: 0, l2: 0 })
  }
  push(chain[0].a.x, chain[0].a.y, 0)
  for (let i = 0; i < chain.length; i++) {
    const seg = chain[i]
    if (seg.kind === "arc") {
      const pi = lineIntersect(seg.a, tangentAt(seg, 0), seg.b, tangentAt(seg, 1))
      if (pi) push(pi.x, pi.y, seg.r)
      else push(seg.b.x, seg.b.y, 0)
      continue
    }
    const next = chain[i + 1]
    if (!next) {
      push(seg.b.x, seg.b.y, 0)
      continue
    }
    if (next.kind === "arc") continue
    const d1x = seg.b.x - seg.a.x
    const d1y = seg.b.y - seg.a.y
    const d2x = next.b.x - next.a.x
    const d2y = next.b.y - next.a.y
    const l1 = Math.hypot(d1x, d1y)
    const l2 = Math.hypot(d2x, d2y)
    if (l1 < 1e-9 || l2 < 1e-9) continue
    const cross = (d1x / l1) * (d2y / l2) - (d1y / l1) * (d2x / l2)
    const dot = (d1x / l1) * (d2x / l2) + (d1y / l1) * (d2y / l2)
    if (Math.abs(Math.atan2(cross, dot)) > 1e-4) push(seg.b.x, seg.b.y, 0)
  }
  const end = chain[chain.length - 1].b
  push(end.x, end.y, 0)
  return ips
}

export function alignmentFromSegments(segs) {
  const warnings = []
  if (!segs.length) return { points: [], warnings: ["No lines or arcs were found."] }
  const { chain, tolerance } = chainSegments(segs)
  if (!chain.length) return { points: [], warnings: ["The entities could not be joined into one alignment."] }
  if (chain.length < segs.length) {
    warnings.push("Some entities were not connected to the main alignment and were left out.")
  }
  if (tolerance > 0.01) warnings.push(`Endpoints were joined with a tolerance of ${tolerance} m.`)
  const points = breakPoints(chain)
  if (points.length < 2) warnings.push("The file did not produce a usable alignment.")
  return { points, warnings }
}

export function importDxf(text) {
  const warnings = []
  if (!text || text.includes("\0")) {
    return { points: [], warnings: ["This file is not an ASCII DXF. Save the DWG as ASCII DXF and import that."] }
  }
  const entities = readEntities(parsePairs(text))
  const geometric = entities.filter((e) => e.seg)
  const skipped = entities.filter((e) => e.skipped)
  if (skipped.some((e) => e.skipped === "block")) {
    warnings.push("Block inserts were skipped. Explode them to lines and arcs before saving the DXF.")
  }
  if (!geometric.length) {
    return { points: [], warnings: [...warnings, "No lines or arcs were found in the DXF."] }
  }
  const layers = [...new Set(geometric.map((e) => e.layer))]
  const hasLayer = layers.some((l) => l.toLowerCase() === ALIGNMENT_LAYER)
  const chosen = hasLayer ? geometric.filter((e) => e.layer.toLowerCase() === ALIGNMENT_LAYER) : geometric
  if (!hasLayer) {
    warnings.push(`No layer named ${ALIGNMENT_LAYER}. Imported layers: ${layers.join(", ")}.`)
  }
  const result = alignmentFromSegments(chosen.map((e) => e.seg))
  return { points: result.points, warnings: [...warnings, ...result.warnings] }
}
