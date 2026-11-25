// @ts-nocheck
const ALIGN = "#d20f0f"
const CURVE = "#14823a"
const LABEL = "#1639c2"
const GRID = "#e4e4e4"

function niceStep(pixelsPerUnit, target = 72) {
  const raw = target / Math.max(pixelsPerUnit, 1e-12)
  const pow = 10 ** Math.floor(Math.log10(raw))
  const m = raw / pow
  const n = m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10
  return n * pow
}

function drawGrid(ctx, view, stepX, stepY) {
  const { width, height, toWorld, toScreen } = view
  const [xA, yA] = toWorld(0, 0)
  const [xB, yB] = toWorld(width, height)
  const minX = Math.min(xA, xB)
  const maxX = Math.max(xA, xB)
  const minY = Math.min(yA, yB)
  const maxY = Math.max(yA, yB)
  ctx.save()
  ctx.strokeStyle = GRID
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = Math.ceil(minX / stepX) * stepX; x <= maxX; x += stepX) {
    const [sx] = toScreen(x, 0)
    ctx.moveTo(sx, 0)
    ctx.lineTo(sx, height)
  }
  for (let y = Math.ceil(minY / stepY) * stepY; y <= maxY; y += stepY) {
    const [, sy] = toScreen(0, y)
    ctx.moveTo(0, sy)
    ctx.lineTo(width, sy)
  }
  ctx.stroke()
  ctx.restore()
}

function fmt(n, digits = 3) {
  if (!Number.isFinite(n)) return ""
  const text = n.toFixed(digits)
  const shown = Number(text) === 0 ? (0).toFixed(digits) : text
  const [whole, frac] = shown.split(".")
  return `${Number(whole).toLocaleString("en-US")}.${frac}`
}

export function drawPlan(ctx, view, geom, { selected = -1, showCircles = true } = {}) {
  const { toScreen, width, height, state } = view
  drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.font = "11px Segoe UI, sans-serif"

  if (showCircles) {
    ctx.save()
    ctx.strokeStyle = CURVE
    ctx.lineWidth = 1
    for (const circle of geom.circles) {
      const [sx, sy] = toScreen(circle.x, circle.y)
      const sr = circle.r * state.scaleX
      if (!Number.isFinite(sr) || sr < 1 || sr > 1e7) continue
      ctx.beginPath()
      ctx.arc(sx, sy, sr, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  if (geom.polyline.length >= 2) {
    ctx.beginPath()
    geom.polyline.forEach((p, i) => {
      const [sx, sy] = toScreen(p.x, p.y)
      if (i === 0) ctx.moveTo(sx, sy)
      else ctx.lineTo(sx, sy)
    })
    ctx.strokeStyle = ALIGN
    ctx.lineWidth = 1.75
    ctx.stroke()
  }

  const last = geom.markers.length - 1
  const spots = []
  const dots = []
  for (const marker of geom.markers) {
    const [sx, sy] = toScreen(marker.x, marker.y)
    if (sx < -40 || sy < -40 || sx > width + 40 || sy > height + 40) continue
    const curve = marker.r > 0
    const keep = marker.index === 0 || marker.index === last || marker.index === selected || curve
    if (!keep && dots.some(([x, y]) => Math.hypot(x - sx, y - sy) < 8)) continue
    dots.push([sx, sy])
    ctx.beginPath()
    ctx.arc(sx, sy, marker.index === selected ? 5 : 3.5, 0, Math.PI * 2)
    ctx.fillStyle = ALIGN
    ctx.fill()
    if (marker.index === selected) {
      ctx.strokeStyle = "#1d4e89"
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
    spots.push({ marker, sx, sy, keep })
  }
  spots.sort((a, b) => Number(b.keep) - Number(a.keep))
  const used = []
  ctx.fillStyle = LABEL
  ctx.textAlign = "left"
  ctx.textBaseline = "bottom"
  for (const spot of spots) {
    const curve = spot.marker.r > 0
    if (!curve && used.some(([x, y]) => Math.hypot(x - spot.sx, y - spot.sy) < 78)) continue
    const text = curve
      ? `${fmt(spot.marker.x, 6)}, ${fmt(spot.marker.y, 6)}   R ${fmt(spot.marker.r, 6)}`
      : spot.keep
        ? `${spot.marker.index + 1}   ${fmt(spot.marker.x)}, ${fmt(spot.marker.y)}`
        : String(spot.marker.index + 1)
    let dx = 8
    let dy = -6
    if (curve) {
      const shifts = [
        [8, -6],
        [8, 16],
        [-8, -6],
        [-8, 16],
      ]
      for (const [sx, sy] of shifts) {
        const near = used.some(([x, y]) => Math.hypot(x - (spot.sx + sx), y - (spot.sy + sy)) < 36)
        if (!near) {
          dx = sx
          dy = sy
          break
        }
      }
      ctx.textAlign = dx < 0 ? "right" : "left"
    } else ctx.textAlign = "left"
    ctx.fillText(text, spot.sx + dx, spot.sy + dy)
    used.push([spot.sx + dx, spot.sy + dy])
  }
}

function textBox(sx, sy, text, align, baseline) {
  const width = Math.max(12, text.length * 7.2)
  const height = 12
  let x = sx
  let y = sy
  if (align === "center") x -= width / 2
  if (align === "right") x -= width
  if (baseline === "bottom") y -= height
  if (baseline === "middle") y -= height / 2
  return { x, y, w: width, h: height }
}

function crowded(used, box) {
  return used.some(
    (item) => item.x < box.x + box.w + 3 && item.x + item.w + 3 > box.x && item.y < box.y + box.h + 3 && item.y + item.h + 3 > box.y,
  )
}

function paintLabel(ctx, text, sx, sy, align, baseline, color, used, width, height) {
  const shifts = [
    [0, 0],
    [-32, 0],
    [32, 0],
    [0, baseline === "top" ? 18 : -18],
    [-56, 0],
    [56, 0],
  ]
  for (const [shiftX, shiftY] of shifts) {
    const box = textBox(sx + shiftX, sy + shiftY, text, align, baseline)
    let dx = 0
    if (box.x < 4) dx = 4 - box.x
    if (box.x + box.w > width - 4) dx = Math.min(dx, width - 4 - (box.x + box.w))
    const moved = { x: box.x + dx, y: box.y, w: box.w, h: box.h }
    if (moved.y < 2 || moved.y + moved.h > height - 2) continue
    if (crowded(used, moved)) continue
    used.push(moved)
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.textBaseline = baseline
    ctx.fillText(text, sx + shiftX + dx, sy + shiftY)
    return
  }
}

export function drawProfile(ctx, view, profile, points = []) {
  const { toScreen, state, width, height } = view
  if (!profile.samples.length) {
    drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
    return
  }
  drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.font = "12px Segoe UI, sans-serif"

  ctx.beginPath()
  profile.samples.forEach((p, i) => {
    const [sx, sy] = toScreen(p.station, p.level)
    if (i === 0) ctx.moveTo(sx, sy)
    else ctx.lineTo(sx, sy)
  })
  ctx.strokeStyle = ALIGN
  ctx.lineWidth = 1.5
  ctx.stroke()

  const ticks = []
  const pushTick = (station, level, drop) => {
    if (!Number.isFinite(station) || !Number.isFinite(level)) return
    const [sx, sy] = toScreen(station, level)
    if (sx < -30 || sx > width + 30) return
    ticks.push({ station, level, sx, sy, drop })
  }
  if (points.length) {
    pushTick(points[0].station, points[0].level, false)
    pushTick(points[points.length - 1].station, points[points.length - 1].level, false)
  }
  for (const curve of profile.curves) {
    pushTick(curve.bvc, profile.elevationAt(curve.bvc), false)
    pushTick(curve.station, curve.level, true)
    pushTick(curve.evc, profile.elevationAt(curve.evc), false)
  }
  if (!ticks.length) return

  let lowest = 0
  for (const tick of ticks) lowest = Math.max(lowest, tick.sy)
  for (const sample of profile.samples) {
    const [, sy] = toScreen(sample.station, sample.level)
    lowest = Math.max(lowest, sy)
  }
  const axisY = Math.min(height - 26, Math.max(lowest + 72, height * 0.78))
  const [axisX0] = toScreen(profile.samples[0].station, 0)
  const [axisX1] = toScreen(profile.samples[profile.samples.length - 1].station, 0)
  ctx.strokeStyle = LABEL
  ctx.lineWidth = 1.25
  ctx.beginPath()
  ctx.moveTo(Math.min(axisX0, axisX1), axisY)
  ctx.lineTo(Math.max(axisX0, axisX1), axisY)
  ctx.stroke()

  const used = []
  for (const tick of ticks) {
    if (tick.drop) {
      ctx.beginPath()
      ctx.moveTo(tick.sx, tick.sy)
      ctx.lineTo(tick.sx, axisY)
      ctx.strokeStyle = LABEL
      ctx.lineWidth = 1.25
      ctx.stroke()
    }
    ctx.fillStyle = ALIGN
    ctx.fillRect(tick.sx - 3.5, tick.sy - 3.5, 7, 7)
    ctx.fillRect(tick.sx - 3.5, axisY - 3.5, 7, 7)
    paintLabel(ctx, tick.level.toFixed(3), tick.sx, tick.sy - 8, "center", "bottom", LABEL, used, width, height)
    paintLabel(ctx, tick.station.toFixed(3), tick.sx, axisY - 8, "center", "bottom", LABEL, used, width, height)
  }
}

function drawMessage(ctx, text) {
  ctx.fillStyle = "#555"
  ctx.font = "13px Segoe UI, sans-serif"
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.fillText(text, 16, 16)
}

export function drawSpanPlan(ctx, view, geom, piers = []) {
  const { toScreen, width, height, state } = view
  if (!geom?.polyline?.length) {
    drawGrid(ctx, view, 40, 40)
    drawMessage(ctx, "Apply the alignment to bring the plan here.")
    return
  }
  drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.beginPath()
  geom.polyline.forEach((p, i) => {
    const [sx, sy] = toScreen(p.x, p.y)
    if (i === 0) ctx.moveTo(sx, sy)
    else ctx.lineTo(sx, sy)
  })
  ctx.strokeStyle = ALIGN
  ctx.lineWidth = 1.75
  ctx.stroke()

  ctx.font = "11px Segoe UI, sans-serif"
  ctx.fillStyle = LABEL
  ctx.textAlign = "left"
  ctx.textBaseline = "bottom"
  for (const pier of piers) {
    if (!Number.isFinite(pier.x) || !Number.isFinite(pier.y)) continue
    const [sx, sy] = toScreen(pier.x, pier.y)
    if (sx < -80 || sy < -40 || sx > width + 80 || sy > height + 40) continue
    ctx.fillStyle = ALIGN
    ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5)
    ctx.fillStyle = LABEL
    ctx.fillText(pier.name || "", sx + 6, sy - 4)
  }
}

export function drawSpanProfile(ctx, view, profile, piers = [], ip1 = 0) {
  const { toScreen, state, width, height } = view
  if (!profile?.samples?.length && !piers.length) {
    drawGrid(ctx, view, 40, 40)
    drawMessage(ctx, "Apply the alignment to bring the profile here.")
    return
  }
  drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.font = "11px Segoe UI, sans-serif"

  if (profile?.samples?.length) {
    ctx.beginPath()
    profile.samples.forEach((p, i) => {
      const [sx, sy] = toScreen(ip1 + p.station, p.level)
      if (i === 0) ctx.moveTo(sx, sy)
      else ctx.lineTo(sx, sy)
    })
    ctx.strokeStyle = CURVE
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  const marks = piers.filter((p) => Number.isFinite(p.km))
  if (!marks.length) return
  const nameY = height - 8
  ctx.textAlign = "center"
  ctx.lineWidth = 1
  for (const pier of marks) {
    const level = Number.isFinite(pier.level) ? pier.level : profile?.samples?.[0]?.level
    const [sx, sy] = toScreen(pier.km, Number.isFinite(level) ? level : 0)
    if (sx < -40 || sx > width + 40) continue
    if (Number.isFinite(pier.level)) {
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx, nameY - 14)
      ctx.strokeStyle = "#9a9a9a"
      ctx.stroke()
      ctx.fillStyle = LABEL
      ctx.textBaseline = "bottom"
      ctx.fillText(pier.level.toFixed(3), sx, sy - 3)
    }
    ctx.fillStyle = LABEL
    ctx.textBaseline = "bottom"
    ctx.fillText(pier.name || "", sx, nameY)
  }
}

const SEGMENT = "#2a2a2a"

function traceSegment(ctx, toScreen, samples) {
  ctx.beginPath()
  samples.forEach((point, index) => {
    const [sx, sy] = toScreen(point.east.x, point.east.y)
    if (index === 0) ctx.moveTo(sx, sy)
    else ctx.lineTo(sx, sy)
  })
  for (let index = samples.length - 1; index >= 0; index--) {
    const [sx, sy] = toScreen(samples[index].west.x, samples[index].west.y)
    ctx.lineTo(sx, sy)
  }
  ctx.closePath()
}

export function drawSegmentPlan(ctx, view, layout, selected = -1) {
  const { toScreen, width, height, state } = view
  const all = layout?.segments || []
  const segments = all.filter((segment) => segment.outline?.length >= 2)
  if (!segments.length) {
    drawGrid(ctx, view, 40, 40)
    drawMessage(ctx, "Apply the alignment to draw the segments on the plan.")
    return
  }
  drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.font = "11px Segoe UI, sans-serif"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"

  for (const segment of segments) {
    traceSegment(ctx, toScreen, segment.outline)
    ctx.fillStyle = "#ffffff"
    ctx.fill()
    ctx.strokeStyle = SEGMENT
    ctx.lineWidth = 1
    ctx.setLineDash([])
    ctx.stroke()
  }

  for (const segment of segments) {
    const open = segment.outline[0].center
    const close = segment.outline[segment.outline.length - 1].center
    const [ax, ay] = toScreen(open.x, open.y)
    const [bx, by] = toScreen(close.x, close.y)
    if (Math.hypot(bx - ax, by - ay) < 28) continue
    const mid = segment.outline[Math.floor(segment.outline.length / 2)].center
    const [sx, sy] = toScreen(mid.x, mid.y)
    if (sx < 0 || sy < 0 || sx > width || sy > height) continue
    ctx.fillStyle = LABEL
    ctx.fillText(segment.label || "", sx, sy)
  }

  for (const joint of layout?.joints || []) {
    if (!joint?.first || !Number.isFinite(joint.center?.x) || !Number.isFinite(joint.center?.y)) continue
    const [sx, sy] = toScreen(joint.center.x, joint.center.y)
    ctx.beginPath()
    ctx.arc(sx, sy, 7, 0, Math.PI * 2)
    ctx.strokeStyle = "#c45c00"
    ctx.lineWidth = 2
    ctx.setLineDash([])
    ctx.stroke()
  }

  ctx.textAlign = "left"
  ctx.textBaseline = "bottom"
  for (const pier of layout?.piers || []) {
    if (!Number.isFinite(pier.x) || !Number.isFinite(pier.y)) continue
    const [sx, sy] = toScreen(pier.x, pier.y)
    ctx.fillStyle = LABEL
    ctx.fillText(pier.name || "", sx + 6, sy - 4)
  }
}

function deckLevel(station, profile, piers) {
  if (profile?.elevationAt) {
    const level = profile.elevationAt(station)
    if (Number.isFinite(level)) return level
  }
  if (!piers.length) return 0
  if (station <= piers[0].station) return piers[0].z
  if (station >= piers[piers.length - 1].station) return piers[piers.length - 1].z
  for (let i = 0; i < piers.length - 1; i++) {
    const a = piers[i]
    const b = piers[i + 1]
    if (station >= a.station && station <= b.station) {
      const span = b.station - a.station
      if (!(span > 1e-9)) return a.z
      const t = (station - a.station) / span
      return a.z + t * (b.z - a.z)
    }
  }
  return piers[0].z
}

function flatDeckLevel(piers) {
  if (!piers.length) return 0
  let sum = 0
  for (const pier of piers) sum += pier.z
  return sum / piers.length
}

const ELEV_OUTLINE = "#2a2a2a"
const ELEV_JOINT = "#555555"

function drawSegmentJoint(ctx, toScreen, ip1, station, deckTop, girderDepth) {
  const [jx, syTop] = toScreen(ip1 + station, deckTop)
  const [, syBot] = toScreen(ip1 + station, deckTop - girderDepth)
  ctx.save()
  ctx.strokeStyle = ELEV_JOINT
  ctx.lineWidth = 1
  ctx.setLineDash([2, 3])
  ctx.beginPath()
  ctx.moveTo(jx, syTop)
  ctx.lineTo(jx, syBot)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

function drawPierCenterline(ctx, toScreen, ip1, station, deckTop, girderDepth) {
  const [cx, syTop] = toScreen(ip1 + station, deckTop + 0.4)
  const [, syBot] = toScreen(ip1 + station, deckTop - girderDepth - 1.2)
  ctx.save()
  ctx.strokeStyle = ELEV_JOINT
  ctx.lineWidth = 1
  ctx.setLineDash([2, 3])
  ctx.beginPath()
  ctx.moveTo(cx, syTop)
  ctx.lineTo(cx, syBot)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

export function drawSegmentElevation(
  ctx,
  view,
  layout,
  _selected = -1,
  { ip1 = 0, depth = 0, profile = null } = {},
) {
  const { toScreen, width, state } = view
  const girderDepth = Number(depth) > 1e-6 ? Number(depth) : 2
  const segments = (layout?.segments || []).filter((segment) => segment.station1 - segment.station0 > 1e-6)
  const piers = (layout?.piers || []).filter((pier) => Number.isFinite(pier.station) && Number.isFinite(pier.z))
  if (!segments.length && !piers.length) {
    drawGrid(ctx, view, 40, 40)
    drawMessage(ctx, "Apply the alignment to draw the vertical elevation.")
    return
  }
  drawGrid(ctx, view, niceStep(state.scaleX), niceStep(state.scaleY))
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.font = "11px Segoe UI, sans-serif"

  const deckTop = flatDeckLevel(piers)
  const startStation = layout?.startStation ?? segments[0]?.station0 ?? piers[0]?.station ?? 0
  const endStation = layout?.endStation ?? segments[segments.length - 1]?.station1 ?? piers[piers.length - 1]?.station ?? startStation
  const deckBottom = deckTop - girderDepth

  const [x0, yTop0] = toScreen(ip1 + startStation, deckTop)
  const [x1, yTop1] = toScreen(ip1 + endStation, deckTop)
  const [, yBot0] = toScreen(ip1 + startStation, deckBottom)
  const [, yBot1] = toScreen(ip1 + endStation, deckBottom)

  ctx.beginPath()
  ctx.moveTo(x0, yTop0)
  ctx.lineTo(x1, yTop1)
  ctx.lineTo(x1, yBot1)
  ctx.lineTo(x0, yBot0)
  ctx.closePath()
  ctx.fillStyle = "#ffffff"
  ctx.fill()
  ctx.strokeStyle = ELEV_OUTLINE
  ctx.lineWidth = 1
  ctx.setLineDash([])
  ctx.stroke()

  for (let index = 1; index < segments.length; index++) {
    drawSegmentJoint(ctx, toScreen, ip1, segments[index].station0, deckTop, girderDepth)
  }

  for (const pier of piers) {
    drawPierCenterline(ctx, toScreen, ip1, pier.station, deckTop, girderDepth)
  }

  ctx.textBaseline = "bottom"
  ctx.textAlign = "center"
  for (const pier of piers) {
    const [sx, sy] = toScreen(ip1 + pier.station, deckTop)
    if (sx < -40 || sx > width + 40) continue
    ctx.fillStyle = LABEL
    ctx.fillText(pier.name || "", sx, sy - 4)
  }
}
