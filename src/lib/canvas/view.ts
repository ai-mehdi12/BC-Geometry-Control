// @ts-nocheck
/** Pan and zoom for a canvas. Plan view keeps equal scales; the profile does not. */

export function createView(canvas, options) {
  const equal = options.equal !== false
  const yUp = options.yUp !== false
  const exaggeration = options.exaggeration || 0
  const state = { cx: 0, cy: 0, scaleX: 1, scaleY: 1 }
  let bounds = null
  let userMoved = false
  let drag = null

  function resize() {
    const dpr = window.devicePixelRatio || 1
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const pw = Math.max(1, Math.round(w * dpr))
    const ph = Math.max(1, Math.round(h * dpr))
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
    }
    return { w, h, dpr }
  }

  function toScreen(x, y) {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    return [
      (x - state.cx) * state.scaleX + w / 2,
      yUp ? h / 2 - (y - state.cy) * state.scaleY : h / 2 + (y - state.cy) * state.scaleY,
    ]
  }

  function toWorld(sx, sy) {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    return [
      (sx - w / 2) / state.scaleX + state.cx,
      yUp ? (h / 2 - sy) / state.scaleY + state.cy : (sy - h / 2) / state.scaleY + state.cy,
    ]
  }

  function fit(next, pad = 0.14) {
    bounds = next
    userMoved = false
    applyFit(pad)
  }

  function applyFit(pad = 0.14) {
    const { w, h } = resize()
    if (!bounds || w < 2 || h < 2) return
    const bw = Math.max(bounds.maxX - bounds.minX, 1e-6)
    const bh = Math.max(bounds.maxY - bounds.minY, 1e-6)
    state.cx = (bounds.minX + bounds.maxX) / 2
    state.cy = (bounds.minY + bounds.maxY) / 2
    const sx = (w * (1 - pad)) / bw
    const sy = (h * (1 - pad)) / bh
    if (equal) {
      const s = Math.min(sx, sy)
      state.scaleX = s
      state.scaleY = s
    } else if (exaggeration > 0) {
      state.scaleX = (w * (1 - pad)) / bw
      let scaleY = state.scaleX * exaggeration
      const maxH = h * 0.72
      if (bh * scaleY > maxH) scaleY = maxH / bh
      state.scaleY = scaleY
    } else {
      state.scaleX = sx
      state.scaleY = sy
    }
  }

  function draw() {
    const { w, h, dpr } = resize()
    const ctx = canvas.getContext("2d")
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    options.draw(ctx, { toScreen, toWorld, width: w, height: h, state })
  }

  const onWheel = (event) => {
    event.preventDefault()
    const rect = canvas.getBoundingClientRect()
    const sx = event.clientX - rect.left
    const sy = event.clientY - rect.top
    const [wx, wy] = toWorld(sx, sy)
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
    state.scaleX *= factor
    state.scaleY *= factor
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    state.cx = wx - (sx - w / 2) / state.scaleX
    state.cy = yUp ? wy - (h / 2 - sy) / state.scaleY : wy - (sy - h / 2) / state.scaleY
    userMoved = true
    draw()
  }
  const onPointerDown = (event) => {
    canvas.setPointerCapture(event.pointerId)
    drag = { x: event.clientX, y: event.clientY, cx: state.cx, cy: state.cy }
  }
  const onPointerMove = (event) => {
    const rect = canvas.getBoundingClientRect()
    const [wx, wy] = toWorld(event.clientX - rect.left, event.clientY - rect.top)
    options.onPointer?.({ x: wx, y: wy, inside: true })
    if (!drag) return
    state.cx = drag.cx - (event.clientX - drag.x) / state.scaleX
    state.cy = yUp
      ? drag.cy + (event.clientY - drag.y) / state.scaleY
      : drag.cy - (event.clientY - drag.y) / state.scaleY
    userMoved = true
    draw()
  }
  const endDrag = () => {
    drag = null
  }
  const onLeave = () => options.onPointer?.({ inside: false })

  canvas.addEventListener("wheel", onWheel, { passive: false })
  canvas.addEventListener("pointerdown", onPointerDown)
  canvas.addEventListener("pointermove", onPointerMove)
  canvas.addEventListener("pointerup", endDrag)
  canvas.addEventListener("pointercancel", endDrag)
  canvas.addEventListener("pointerleave", onLeave)

  const observer = new ResizeObserver(() => {
    if (!userMoved && bounds) applyFit()
    draw()
  })
  observer.observe(canvas)

  return {
    draw,
    fit,
    toScreen,
    toWorld,
    scales: () => ({ x: state.scaleX, y: state.scaleY }),
    destroy() {
      observer.disconnect()
      canvas.removeEventListener("wheel", onWheel)
      canvas.removeEventListener("pointerdown", onPointerDown)
      canvas.removeEventListener("pointermove", onPointerMove)
      canvas.removeEventListener("pointerup", endDrag)
      canvas.removeEventListener("pointercancel", endDrag)
      canvas.removeEventListener("pointerleave", onLeave)
    },
  }
}
