/**
 * Visualization of the Center cells already shown on erection-sheet row 6.
 * These functions do not calculate erection error.
 */
import {
  buildControlLineSeries,
  controlLineSegments,
  controlLineXRange,
  controlLineYRange,
  formatSignedControlLine,
  intermediatePierMarks,
} from "./control-line-graph"

export type ErectionErrorPoint = {
  index: number
  label: string
  x: number
  y: number
  stageName: string
  surveyedOn: string
}

/** A plotted error must already be a finite number. Blank text is not converted to zero. */
export function finiteCenterError(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  return value
}

export function erectionGraphStageTitle(stageNames: string[]) {
  const names = [...new Set(stageNames.map((name) => String(name || "").trim()).filter(Boolean))]
  if (names.length === 1) return names[0]
  if (names.length > 1) return "Mixed stages"
  return ""
}

export function erectionErrorTooltip(point: ErectionErrorPoint, errorLabel: string) {
  const lines = [
    `Node: ${point.label}`,
    `X: ${point.x.toFixed(3)} m`,
    "Control Point: Center",
    `${errorLabel}: ${formatSignedControlLine(point.y)} mm`,
  ]
  if (point.stageName.trim()) lines.push(`Stage: ${point.stageName.trim()}`)
  if (point.surveyedOn.trim()) lines.push(`Survey Date: ${point.surveyedOn.trim()}`)
  return lines.join("\n")
}

export function erectionErrorGraphModel(input: {
  labels: string[]
  stationX: (number | null)[]
  centerErrors: unknown[]
  stageNames: string[]
  surveyedOn: string[]
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
}) {
  const values = input.centerErrors.map(finiteCenterError)
  const stationX = input.stationX.map((value) => (value != null && Number.isFinite(value) ? value : Number.NaN))
  const series = buildControlLineSeries({
    labels: input.labels,
    localX: stationX,
    values,
  })
  const runs: ErectionErrorPoint[][] = series.runs.map((run) =>
    run.map((point) => ({
      index: point.index,
      label: point.label,
      x: point.x,
      y: point.y,
      stageName: String(input.stageNames[point.index] || ""),
      surveyedOn: String(input.surveyedOn[point.index] || ""),
    })),
  )
  const piers = intermediatePierMarks(input.piers, input.direction)
  return {
    runs,
    segments: controlLineSegments(runs),
    plottedCount: series.plottedCount,
    piers,
    xRange: controlLineXRange(stationX, piers.map((pier) => pier.x), input.bcmLength),
    yRange: controlLineYRange(values),
    stageTitle: erectionGraphStageTitle(input.stageNames),
  }
}
