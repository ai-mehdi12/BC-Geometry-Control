// @ts-nocheck
/** Horizontal alignment from intersection points (X, Y, R, L1, L2). */

const TAU = Math.PI * 2

export function clothoidXY(l, L, R) {
  if (!(l > 0) || !(L > 0) || !(R > 0)) return { x: 0, y: 0, beta: 0 }
  const beta = (l * l) / (2 * R * L)
  const b2 = beta * beta
  const b3 = b2 * beta
  const b4 = b2 * b2
  const b5 = b4 * beta
  const b6 = b4 * b2
  const b7 = b6 * beta
  const b8 = b4 * b4
  const b9 = b8 * beta
  const b10 = b8 * b2
  const b11 = b10 * beta
  const x = l * (1 - b2 / 10 + b4 / 216 - b6 / 9360 + b8 / 685440 - b10 / 76204800)
  const y = l * (beta / 3 - b3 / 42 + b5 / 1320 - b7 / 75600 + b9 / 6894720 - b11 / 1089728640)
  return { x, y, beta }
}

function spiralShift(L, R) {
  if (!(L > 0)) return { p: 0, q: 0, beta: 0 }
  const { x, y, beta } = clothoidXY(L, L, R)
  return {
    p: y - R * (1 - Math.cos(beta)),
    q: x - R * Math.sin(beta),
    beta,
  }
}

function unit(dx, dy) {
  const len = Math.hypot(dx, dy)
  if (len < 1e-9) return null
  return { x: dx / len, y: dy / len, len }
}

function left(u) {
  return { x: -u.y, y: u.x }
}

function clothoidPoint(origin, u, n, side, l, L, R) {
  const c = clothoidXY(l, L, R)
  return {
    x: origin.x + u.x * c.x + side * n.x * c.y,
    y: origin.y + u.y * c.x + side * n.y * c.y,
  }
}

function spiralOutPoint(st, u, n, side, s, L, R) {
  const l = L - s
  const c = clothoidXY(l, L, R)
  return {
    x: st.x - u.x * c.x + side * n.x * c.y,
    y: st.y - u.y * c.x + side * n.y * c.y,
  }
}

function signedSweep(a0, a1, side) {
  let sweep = a1 - a0
  if (side > 0) {
    while (sweep < 0) sweep += TAU
    if (sweep > TAU - 1e-12) sweep = 0
  } else {
    while (sweep > 0) sweep -= TAU
    if (sweep < -TAU + 1e-12) sweep = 0
  }
  return sweep
}

function isArcEnd(p) {
  return p.r > 0 && p.sweep && Number.isFinite(p.cx) && Number.isFinite(p.cy)
}

function fitCurve(prev, ip, next, index, warnings) {
  const u1 = unit(ip.x - prev.x, ip.y - prev.y)
  const u2 = unit(next.x - ip.x, next.y - ip.y)
  const label = `IP ${index + 1}`
  if (!u1 || !u2) {
    warnings.push(`${label} is too close to a neighbouring point.`)
    return null
  }
  const delta = Math.atan2(u1.x * u2.y - u1.y * u2.x, u1.x * u2.x + u1.y * u2.y)
  const absDelta = Math.abs(delta)
  if (absDelta < 1e-5) {
    warnings.push(`${label} has no deflection, so its radius is not used.`)
    return null
  }
  if (absDelta > Math.PI - 1e-4) {
    warnings.push(`${label} turns too sharply to place a curve.`)
    return null
  }
  const side = delta >= 0 ? 1 : -1
  const R = ip.r
  let L1 = ip.l1
  let L2 = ip.l2
  let beta1 = L1 / (2 * R)
  let beta2 = L2 / (2 * R)
  if (beta1 + beta2 > absDelta * 0.98) {
    const scale = (absDelta * 0.98) / Math.max(beta1 + beta2, 1e-12)
    L1 *= scale
    L2 *= scale
    beta1 = L1 / (2 * R)
    beta2 = L2 / (2 * R)
    warnings.push(`${label}: transitions were shortened so a circular arc still fits.`)
  }
  const s1 = spiralShift(L1, R)
  const s2 = spiralShift(L2, R)
  const d1 = R + s1.p
  const d2 = R + s2.p
  const sinD = Math.sin(absDelta)
  const cosD = Math.cos(absDelta)
  const f1 = (d2 - d1 * cosD) / sinD
  const f2 = (d1 - d2 * cosD) / sinD
  const T1 = s1.q + f1
  const T2 = s2.q + f2
  if (!(T1 > 0) || !(T2 > 0) || !Number.isFinite(T1) || !Number.isFinite(T2)) {
    warnings.push(`${label}: the curve could not be placed.`)
    return null
  }
  const n1 = left(u1)
  const n2 = left(u2)
  const TS = { x: ip.x - u1.x * T1, y: ip.y - u1.y * T1 }
  const ST = { x: ip.x + u2.x * T2, y: ip.y + u2.y * T2 }
  const F1 = { x: ip.x - u1.x * f1, y: ip.y - u1.y * f1 }
  const center = { x: F1.x + side * n1.x * d1, y: F1.y + side * n1.y * d1 }
  const phi = absDelta - beta1 - beta2
  return { index, side, R, L1, L2, T1, T2, TS, ST, center, phi, u1, u2, n1, n2 }
}

function pushLine(elements, a, b, station) {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (length < 1e-8) return station
  elements.push({
    type: "line",
    x0: a.x,
    y0: a.y,
    x1: b.x,
    y1: b.y,
    length,
    station,
  })
  return station + length
}

function pointOnElement(el, ds) {
  if (el.type === "line") {
    const t = el.length === 0 ? 0 : ds / el.length
    return { x: el.x0 + (el.x1 - el.x0) * t, y: el.y0 + (el.y1 - el.y0) * t }
  }
  if (el.type === "arc") {
    const t = el.length === 0 ? 0 : ds / el.length
    const ang = el.a0 + el.sweep * t
    return { x: el.cx + el.r * Math.cos(ang), y: el.cy + el.r * Math.sin(ang) }
  }
  if (el.type === "spiral-in") {
    return clothoidPoint(el.ts, el.u, el.n, el.side, (el.start || 0) + ds, el.L, el.R)
  }
  return spiralOutPoint(el.st, el.u, el.n, el.side, ds, el.L, el.R)
}

function sampleElements(elements) {
  const pts = []
  const push = (p, station) => {
    const last = pts[pts.length - 1]
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-8 && Math.abs(last.station - station) < 1e-8) return
    pts.push({ x: p.x, y: p.y, station })
  }
  for (const el of elements) {
    if (el.type === "line") {
      push(pointOnElement(el, 0), el.station)
      push(pointOnElement(el, el.length), el.station + el.length)
      continue
    }
    const step = el.type === "arc" ? Math.max(el.r * (2 * Math.PI / 180), 0.5) : 2
    const n = Math.max(2, Math.ceil(el.length / step))
    for (let i = 0; i <= n; i++) {
      const ds = (el.length * i) / n
      push(pointOnElement(el, ds), el.station + ds)
    }
  }
  return pts
}

export function buildAlignment(rawIps) {
  const warnings = []
  const ips = []
  for (const raw of rawIps) {
    const x = Number(raw.x)
    const y = Number(raw.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    ips.push({
      x,
      y,
      r: Math.max(0, Number(raw.r) || 0),
      l1: Math.max(0, Number(raw.l1) || 0),
      l2: Math.max(0, Number(raw.l2) || 0),
      cx: Number(raw.cx) || 0,
      cy: Number(raw.cy) || 0,
      sweep: Number(raw.sweep) || 0,
    })
  }
  if (ips.length < 2) {
    return {
      length: 0,
      elements: [],
      polyline: [],
      circles: [],
      markers: ips.map((p, i) => ({ ...p, index: i })),
      warnings: ["Enter at least two horizontal points."],
    }
  }
  if ((ips[0].r > 0 && !isArcEnd(ips[0])) || (ips.at(-1).r > 0 && !isArcEnd(ips.at(-1)))) {
    warnings.push("Radius on the first or last point is ignored. Those points are the ends of the alignment.")
  }

  const curves = new Array(ips.length).fill(null)
  for (let i = 1; i < ips.length - 1; i++) {
    if (ips[i].r > 0 && !isArcEnd(ips[i])) curves[i] = fitCurve(ips[i - 1], ips[i], ips[i + 1], i, warnings)
    else if (ips[i].l1 > 0 || ips[i].l2 > 0) {
      warnings.push(`IP ${i + 1} has a transition length but no radius.`)
    }
  }

  const elements = []
  let station = 0
  let cursor = { x: ips[0].x, y: ips[0].y }

  for (let i = 1; i < ips.length; i++) {
    if (isArcEnd(ips[i])) {
      const center = { x: ips[i].cx, y: ips[i].cy }
      const target = { x: ips[i].x, y: ips[i].y }
      const a0 = Math.atan2(cursor.y - center.y, cursor.x - center.x)
      const a1 = Math.atan2(target.y - center.y, target.x - center.x)
      let sweep = a1 - a0
      if (ips[i].sweep > 0) while (sweep <= 1e-9) sweep += TAU
      else while (sweep >= -1e-9) sweep -= TAU
      const length = ips[i].r * Math.abs(sweep)
      if (length > 1e-8) {
        elements.push({
          type: "arc",
          cx: center.x,
          cy: center.y,
          r: ips[i].r,
          a0,
          sweep,
          length,
          station,
        })
        station += length
      }
      cursor = target
      continue
    }
    const curve = curves[i]
    if (!curve) {
      const target = { x: ips[i].x, y: ips[i].y }
      if (Math.hypot(target.x - cursor.x, target.y - cursor.y) < 1e-6) {
        warnings.push(`IP ${i + 1} is at the same position as the previous point.`)
      }
      station = pushLine(elements, cursor, target, station)
      cursor = target
      continue
    }
    const along = (curve.TS.x - cursor.x) * curve.u1.x + (curve.TS.y - cursor.y) * curve.u1.y
    let spiralStart = 0
    if (along < -0.001) {
      const trim = -along
      if (trim < curve.L1 - 0.001) spiralStart = trim
      else warnings.push(`IP ${i + 1}: this curve overlaps the previous element.`)
    } else if (along > 0.0005) station = pushLine(elements, cursor, curve.TS, station)

    const sc =
      curve.L1 > 0.0005
        ? clothoidPoint(curve.TS, curve.u1, curve.n1, curve.side, curve.L1, curve.L1, curve.R)
        : curve.TS
    const cs =
      curve.L2 > 0.0005
        ? spiralOutPoint(curve.ST, curve.u2, curve.n2, curve.side, 0, curve.L2, curve.R)
        : curve.ST

    for (const [name, p] of [
      ["entry", sc],
      ["exit", cs],
    ]) {
      const d = Math.hypot(p.x - curve.center.x, p.y - curve.center.y)
      if (Math.abs(d - curve.R) > 1e-3) {
        warnings.push(`IP ${i + 1}: the ${name} of the curve does not sit on the radius.`)
      }
    }

    if (curve.L1 - spiralStart > 0.0005) {
      elements.push({
        type: "spiral-in",
        ts: curve.TS,
        u: curve.u1,
        n: curve.n1,
        side: curve.side,
        L: curve.L1,
        start: spiralStart,
        R: curve.R,
        length: curve.L1 - spiralStart,
        station,
      })
      station += curve.L1 - spiralStart
    }

    const a0 = Math.atan2(sc.y - curve.center.y, sc.x - curve.center.x)
    const a1 = Math.atan2(cs.y - curve.center.y, cs.x - curve.center.x)
    let sweep = signedSweep(a0, a1, curve.side)
    const target = curve.side * curve.phi
    if (Math.abs(sweep - target) > Math.abs(sweep - TAU * curve.side - target)) sweep -= TAU * curve.side
    if (Math.abs(Math.abs(sweep) - curve.phi) > 1e-3) {
      warnings.push(`IP ${i + 1}: the circular arc does not match the deflection.`)
    }
    if (Math.abs(sweep) > 1e-8) {
      const length = curve.R * Math.abs(sweep)
      elements.push({
        type: "arc",
        cx: curve.center.x,
        cy: curve.center.y,
        r: curve.R,
        a0,
        sweep,
        length,
        station,
      })
      station += length
    }

    if (curve.L2 > 0.0005) {
      elements.push({
        type: "spiral-out",
        st: curve.ST,
        u: curve.u2,
        n: curve.n2,
        side: curve.side,
        L: curve.L2,
        R: curve.R,
        length: curve.L2,
        station,
      })
      station += curve.L2
    }
    cursor = { x: curve.ST.x, y: curve.ST.y }
  }

  return {
    length: station,
    elements,
    polyline: sampleElements(elements),
    circles: [
      ...curves.filter(Boolean).map((c) => ({ x: c.center.x, y: c.center.y, r: c.R })),
      ...ips.filter(isArcEnd).map((p) => ({ x: p.cx, y: p.cy, r: p.r })),
    ],
    markers: ips.map((p, index) => ({ x: p.x, y: p.y, index, r: p.r })),
    warnings,
  }
}

export function pointAtStation(geom, station) {
  if (!geom.elements.length) return null
  const s = Math.min(Math.max(station, 0), geom.length)
  for (const el of geom.elements) {
    if (s <= el.station + el.length + 1e-7) {
      return pointOnElement(el, Math.max(0, s - el.station))
    }
  }
  const last = geom.elements[geom.elements.length - 1]
  return pointOnElement(last, last.length)
}
