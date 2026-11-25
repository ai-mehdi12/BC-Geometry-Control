"use client"

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react"
import { createView } from "@/lib/canvas/view"
import { fmt } from "@/lib/model"

export type CanvasHandle = {
  fit: (bounds: { minX: number; minY: number; maxX: number; maxY: number }) => void
  draw: () => void
  scales: () => { x: number; y: number }
}

type Props = {
  equal: boolean
  exaggeration?: number
  draw: (ctx: CanvasRenderingContext2D, view: unknown) => void
  onFit: () => void
  hud?: "plan" | "profile"
}

export const CanvasFrame = forwardRef<CanvasHandle, Props>(function CanvasFrame(
  { equal, exaggeration, draw, onFit, hud },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hudRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<{ fit: CanvasHandle["fit"]; draw: () => void; scales: () => { x: number; y: number }; destroy: () => void } | null>(null)
  const pendingFit = useRef<Parameters<CanvasHandle["fit"]>[0] | null>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const view = createView(canvas, {
      equal,
      exaggeration,
      draw: (ctx: CanvasRenderingContext2D, next: unknown) => drawRef.current(ctx, next),
      onPointer: (p: { x?: number; y?: number; inside?: boolean }) => {
        const el = hudRef.current
        if (!el) return
        if (!p?.inside || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          el.textContent = ""
          return
        }
        el.textContent = hud === "profile" ? `Station ${fmt(p.x ?? 0, 3)}    Level ${fmt(p.y ?? 0, 3)}` : `X ${fmt(p.x ?? 0, 3)}    Y ${fmt(p.y ?? 0, 3)}`
      },
    })
    viewRef.current = view
    if (pendingFit.current) view.fit(pendingFit.current)
    view.draw()
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [equal, exaggeration, hud])

  useImperativeHandle(ref, () => ({
    fit: (bounds) => {
      pendingFit.current = bounds
      viewRef.current?.fit(bounds)
    },
    draw: () => viewRef.current?.draw(),
    scales: () => viewRef.current?.scales() ?? { x: 1, y: 1 },
  }))

  return (
    <div className="canvas-frame">
      <canvas ref={canvasRef} />
      <button className="fit" type="button" onClick={onFit}>
        Fit
      </button>
      {hud ? <div ref={hudRef} className="hud" /> : null}
    </div>
  )
})
