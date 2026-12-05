"use client"

import { useEffect, useId, useRef, useState } from "react"
import { axisScale, axisTicks, formatAxisTick, graphPlotBox } from "@/lib/control-line-graph"
import {
  erectionAlignmentGraphModel,
  erectionErrorTooltip,
  erectionLatestSurveyToleranceAssessment,
  FABRICATION_TOLERANCE_MM,
  type ErectionGraphContext,
} from "@/lib/erection-error-graph"

type Props = {
  heading: string
  errorLabel: string
  errorKind: "vertical" | "lateral"
  graphContext: ErectionGraphContext
}

export function ErectionErrorGraph({
  heading,
  errorLabel,
  errorKind,
  graphContext,
}: Props) {
  const frameRef = useRef<HTMLDivElement>(null)
  const clipId = useId().replace(/:/g, "")
  const [size, setSize] = useState({ width: 0, height: 0 })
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

  const assessment = erectionLatestSurveyToleranceAssessment(graphContext, errorKind)
  const model = erectionAlignmentGraphModel(graphContext, errorKind)
  const baseBox = graphPlotBox(size.width || 1, size.height || 1)
  const box = {
    margin: { ...baseBox.margin, right: Math.max(56, baseBox.margin.right) },
    plotWidth: Math.max(1, (size.width || 1) - baseBox.margin.left - Math.max(56, baseBox.margin.right)),
    plotHeight: baseBox.plotHeight,
  }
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
    if (left + 240 > size.width) left = clientX - frame.left - 240
    if (top + 120 > size.height) top = clientY - frame.top - 120
    return { left: Math.max(8, left), top: Math.max(8, top) }
  }

  const labelX = box.margin.left + box.plotWidth + 6
  const tolOnScale = (mm: number) => mm >= model.yRange.min - 1e-9 && mm <= model.yRange.max + 1e-9

  return (
    <section className="erection-error-graph">
      <div className="erection-graph-header">
        <div className="erection-graph-heading">{heading}</div>
        <p className={`erection-graph-assessment ${assessment.state}`}>{assessment.text}</p>
      </div>
      <div className="erection-error-plot" ref={frameRef}>
        {size.width > 0 && size.height > 0 ? (
          <svg width={size.width} height={size.height} role="img" aria-label={heading}>
            <defs>
              <clipPath id={clipId}>
                <rect x={box.margin.left} y={box.margin.top} width={box.plotWidth} height={box.plotHeight} />
              </clipPath>
            </defs>
            <rect width={size.width} height={size.height} fill="#fff" />
            <g clipPath={`url(#${clipId})`}>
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
              {tolOnScale(FABRICATION_TOLERANCE_MM) ? (
                <line
                  x1={box.margin.left}
                  x2={box.margin.left + box.plotWidth}
                  y1={sy(FABRICATION_TOLERANCE_MM)}
                  y2={sy(FABRICATION_TOLERANCE_MM)}
                  stroke="#c4161c"
                  strokeWidth={1.1}
                  strokeDasharray="5 3"
                />
              ) : null}
              {tolOnScale(-FABRICATION_TOLERANCE_MM) ? (
                <line
                  x1={box.margin.left}
                  x2={box.margin.left + box.plotWidth}
                  y1={sy(-FABRICATION_TOLERANCE_MM)}
                  y2={sy(-FABRICATION_TOLERANCE_MM)}
                  stroke="#c4161c"
                  strokeWidth={1.1}
                  strokeDasharray="5 3"
                />
              ) : null}
              {model.piers.map((pier) => (
                <line key={`pier-${pier.name}-${pier.x}`} x1={sx(pier.x)} x2={sx(pier.x)} y1={box.margin.top} y2={box.margin.top + box.plotHeight} stroke="#111" strokeWidth={1.25} />
              ))}
              {model.runs.map((run, runIndex) =>
                run.length > 1 ? (
                  <polyline
                    key={alignmentRunKey(run, runIndex)}
                    fill="none"
                    stroke="#c4161c"
                    strokeWidth={1.5}
                    points={run.map((point) => `${sx(point.x)},${sy(point.y)}`).join(" ")}
                  />
                ) : null,
              )}
            </g>
            <rect x={box.margin.left} y={box.margin.top} width={box.plotWidth} height={box.plotHeight} fill="none" stroke="#b5b5b5" />
            {model.stageTitle ? (
              <text x={box.margin.left + box.plotWidth - 10} y={box.margin.top + 16} textAnchor="end" fontSize={model.stageTitle.length > 28 ? 11 : 12} fontWeight={600} fill="#333">
                {model.stageTitle}
              </text>
            ) : null}
            {model.markers.map((point, markerIndex) => (
              <g
                key={alignmentMarkerKey(point, markerIndex)}
                data-node={point.label}
                data-error={point.y}
                onMouseEnter={(event) => {
                  const position = placeTip(event.clientX, event.clientY)
                  setHover({ text: erectionErrorTooltip(point, errorLabel), ...position })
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
            <text x={box.margin.left - 2} y={box.margin.top + box.plotHeight + 30} textAnchor="start" fontSize={11} fill="#444">
              Unit is in mm
            </text>
            {tolOnScale(FABRICATION_TOLERANCE_MM) ? (
              <text x={labelX} y={sy(FABRICATION_TOLERANCE_MM) + 4} textAnchor="start" fontSize={11} fill="#c4161c">
                +20 mm
              </text>
            ) : null}
            {tolOnScale(-FABRICATION_TOLERANCE_MM) ? (
              <text x={labelX} y={sy(-FABRICATION_TOLERANCE_MM) + 4} textAnchor="start" fontSize={11} fill="#c4161c">
                -20 mm
              </text>
            ) : null}
          </svg>
        ) : null}
        {hover ? (
          <div className="erection-error-tip" style={{ left: hover.left, top: hover.top }}>
            {hover.text}
          </div>
        ) : null}
      </div>
    </section>
  )
}

/** Cantilever arms that share a pier reference still need distinct SVG keys. */
function alignmentRunKey(run: { index: number; x: number; y: number }[], runIndex: number) {
  const path = run.map((point) => `${point.index}@${point.x}:${point.y}`).join(">")
  return `run-${runIndex}-${path}`
}

function alignmentMarkerKey(
  point: { index: number; x: number; y: number; stageName: string; surveyedOn: string },
  markerIndex: number,
) {
  return `point-${markerIndex}-${point.index}-${point.x}-${point.y}-${point.surveyedOn}-${point.stageName}`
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