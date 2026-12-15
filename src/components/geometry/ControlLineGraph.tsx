"use client"

import { useEffect, useRef, useState } from "react"
import {
  axisScale,
  axisTicks,
  controlLineGraphModel,
  controlLineTooltipText,
  formatAxisTick,
  graphPlotBox,
  type ControlLineGraphStage,
} from "@/lib/control-line-graph"

type Props = {
  labels: string[]
  localX: number[]
  nodeNumbers: (number | null)[]
  stages: ControlLineGraphStage[]
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
  preview: boolean
  approvalMessage: string
}

export function ControlLineGraph({
  labels,
  localX,
  nodeNumbers,
  stages,
  piers,
  direction,
  bcmLength,
  preview,
  approvalMessage,
}: Props) {
  const frameRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [selectedName, setSelectedName] = useState("")
  const [selectedIndex, setSelectedIndex] = useState(-1)
  const [allStagesY, setAllStagesY] = useState(false)
  const [hover, setHover] = useState<{ text: string; left: number; top: number } | null>(null)

  useEffect(() => {
    const node = frameRef.current
    if (!node) return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (!box) return
      setSize({ width: Math.max(1, Math.floor(box.width)), height: Math.max(1, Math.floor(box.height)) })
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const model = controlLineGraphModel({
    labels,
    localX,
    nodeNumbers,
    stages,
    selectedName,
    selectedIndex,
    allStagesY,
    piers,
    direction,
    bcmLength,
  })
  const box = graphPlotBox(size.width || 1, size.height || 1)
  const xTicks = axisTicks(model.xRange.min, model.xRange.max, Math.max(2, Math.round(box.plotWidth / 80)))
  const yTicks = axisTicks(model.yRange.min, model.yRange.max, Math.max(2, Math.round(box.plotHeight / 36)))
  const xMinor = minorTicks(xTicks.step, xTicks.ticks, model.xRange, box.plotWidth)
  const yMinor = minorTicks(yTicks.step, yTicks.ticks, model.yRange, box.plotHeight)

  const sx = (value: number) => box.margin.left + axisScale(value, model.xRange.min, model.xRange.max, box.plotWidth)
  const sy = (value: number) =>
    box.margin.top + axisScale(model.yRange.max - value, 0, model.yRange.max - model.yRange.min, box.plotHeight)

  const placeTip = (clientX: number, clientY: number) => {
    const frame = frameRef.current?.getBoundingClientRect()
    if (!frame) return { left: 8, top: 8 }
    let left = clientX - frame.left + 14
    let top = clientY - frame.top + 14
    if (left + 210 > size.width) left = clientX - frame.left - 210
    if (top + 96 > size.height) top = clientY - frame.top - 96
    return { left: Math.max(8, left), top: Math.max(8, top) }
  }
  const showStage = (index: number) => {
    if (!stages.length) return
    const next = (index + stages.length) % stages.length
    setSelectedIndex(next)
    setSelectedName(stages[next]?.name ?? "")
    setHover(null)
  }
  const stageLabel = stages.length ? stages[model.stageIndex]?.name.trim() || "Stage" : "No stages"

  return (
    <div className="control-line-graph-pane">
      <div className="control-line-graph-bar">
        <label id="ctrl-stage-label">Construction Stage</label>
        <div className="control-line-stage-stepper">
          <span className="control-line-stage-name" title={stageLabel}>{stageLabel}</span>
          <div className="control-line-stage-arrows" role="group" aria-labelledby="ctrl-stage-label">
            <button type="button" aria-label="Previous construction stage" disabled={stages.length < 2} onClick={() => showStage(model.stageIndex - 1)}>
              <span aria-hidden="true" />
            </button>
            <button type="button" aria-label="Next construction stage" disabled={stages.length < 2} onClick={() => showStage(model.stageIndex + 1)}>
              <span aria-hidden="true" />
            </button>
          </div>
        </div>
        <button
          type="button"
          className={allStagesY ? "active" : undefined}
          aria-pressed={allStagesY}
          onClick={() => setAllStagesY((value) => !value)}
        >
          {allStagesY ? "Fit" : "All stages"}
        </button>
      </div>
      <p className="note">
        The profile plots each control-line value from the table. Zero is drawn on the reference line.
        {preview ? " These values follow the camber currently entered in the table." : ""}
      </p>
      {approvalMessage ? <p className="note">{approvalMessage}</p> : null}
      <div className="control-line-graph" ref={frameRef}>
        {size.width > 0 && size.height > 0 ? (
          <svg width={size.width} height={size.height} role="img" aria-label="Construction stage control line">
            <defs>
              <clipPath id="control-line-plot">
                <rect x={box.margin.left} y={box.margin.top} width={box.plotWidth} height={box.plotHeight} />
              </clipPath>
            </defs>
            <rect width={size.width} height={size.height} fill="#fff" />
            <g clipPath="url(#control-line-plot)">
              {xMinor.map((value) => (
                <line key={`x-minor-${value}`} x1={sx(value)} x2={sx(value)} y1={box.margin.top} y2={box.margin.top + box.plotHeight} stroke="#eeeeee" />
              ))}
              {yMinor.map((value) => (
                <line key={`y-minor-${value}`} y1={sy(value)} y2={sy(value)} x1={box.margin.left} x2={box.margin.left + box.plotWidth} stroke="#eeeeee" />
              ))}
              {xTicks.ticks.map((value) => (
                <line key={`x-major-${value}`} x1={sx(value)} x2={sx(value)} y1={box.margin.top} y2={box.margin.top + box.plotHeight} stroke="#d5d5d5" />
              ))}
              {yTicks.ticks.map((value) => (
                <line key={`y-major-${value}`} y1={sy(value)} y2={sy(value)} x1={box.margin.left} x2={box.margin.left + box.plotWidth} stroke="#d5d5d5" />
              ))}
              <line x1={box.margin.left} x2={box.margin.left + box.plotWidth} y1={sy(0)} y2={sy(0)} stroke="#222" strokeWidth={1.25} />
              {model.piers.map((pier) => (
                <line key={`pier-${pier.name}-${pier.x}`} x1={sx(pier.x)} x2={sx(pier.x)} y1={box.margin.top} y2={box.margin.top + box.plotHeight} stroke="#111" strokeWidth={1.25} />
              ))}
              {model.series.runs.map((run) =>
                run.length > 1 ? (
                  <polyline
                    key={`run-${run[0].index}`}
                    fill="none"
                    stroke="#c4161c"
                    strokeWidth={1.5}
                    points={run.map((point) => `${sx(point.x)},${sy(point.y)}`).join(" ")}
                  />
                ) : null,
              )}
            </g>
            <rect x={box.margin.left} y={box.margin.top} width={box.plotWidth} height={box.plotHeight} fill="none" stroke="#b5b5b5" />
            <text
              x={box.margin.left + box.plotWidth - 10}
              y={box.margin.top + 16}
              textAnchor="end"
              fontSize={model.stageTitle.length > 28 ? 11 : 12}
              fontWeight={600}
              fill="#333"
            >
              {model.stageTitle}
            </text>
            {model.series.runs.flat().map((point) => (
              <g
                key={`point-${point.index}`}
                data-node={point.label}
                onMouseEnter={(event) => {
                  const position = placeTip(event.clientX, event.clientY)
                  setHover({ text: controlLineTooltipText(point, model.stageName), ...position })
                }}
                onMouseLeave={() => setHover(null)}
              >
                <circle cx={sx(point.x)} cy={sy(point.y)} r={8} fill="transparent" />
                <circle cx={sx(point.x)} cy={sy(point.y)} r={4} fill="#c4161c" />
              </g>
            ))}
            {model.piers.map((pier, index) => {
              const x = sx(pier.x)
              const previous = index > 0 ? sx(model.piers[index - 1].x) : Number.NaN
              const stacked = Number.isFinite(previous) && Math.abs(x - previous) < 56
              const anchor = x < box.margin.left + 28 ? "start" : x > box.margin.left + box.plotWidth - 28 ? "end" : "middle"
              return (
                <text key={`pier-label-${pier.name}-${index}`} x={x} y={stacked ? 28 : 16} textAnchor={anchor} fontSize={12} fontWeight={600} fill="#111">
                  {pier.name}
                </text>
              )
            })}
            {xTicks.ticks.map((value) => (
              <text key={`x-label-${value}`} x={sx(value)} y={box.margin.top + box.plotHeight + 16} textAnchor="middle" fontSize={11} fill="#1c1c1c">
                {formatAxisTick(value, xTicks.step)}
              </text>
            ))}
            {yTicks.ticks.map((value) => (
              <text key={`y-label-${value}`} x={box.margin.left - 8} y={sy(value) + 4} textAnchor="end" fontSize={11} fill="#1c1c1c">
                {formatAxisTick(value, yTicks.step)}
              </text>
            ))}
            <text x={box.margin.left + box.plotWidth / 2} y={size.height - 8} textAnchor="middle" fontSize={12} fill="#1c1c1c">
              X (m)
            </text>
            <text
              transform={`translate(${box.margin.left - 44} ${box.margin.top + box.plotHeight / 2}) rotate(-90)`}
              textAnchor="middle"
              fontSize={12}
              fontWeight={600}
              fill="#17365d"
            >
              Control Line (mm)
            </text>
          </svg>
        ) : null}
        {hover ? (
          <div className="control-line-tip" style={{ left: hover.left, top: hover.top }}>
            {hover.text}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function minorTicks(step: number, majors: number[], range: { min: number; max: number }, plotLength: number) {
  const minor = step / 5
  if (!(minor > 0) || !(range.max > range.min) || (minor / (range.max - range.min)) * plotLength < 8) return []
  const start = Math.ceil((range.min - minor * 1e-9) / minor) * minor
  const count = Math.floor((range.max - start) / minor + 1e-9)
  const majorKeys = new Set(majors.map((value) => value.toFixed(6)))
  const ticks: number[] = []
  for (let index = 0; index <= count; index++) {
    const value = Number((start + index * minor).toPrecision(12))
    if (value < range.min - minor * 1e-6 || value > range.max + minor * 1e-6) continue
    if (majorKeys.has(value.toFixed(6))) continue
    ticks.push(value)
  }
  return ticks
}
