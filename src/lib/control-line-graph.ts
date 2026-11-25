/** Visualization of the Control Line table. These functions do not calculate camber or deflection. */

export type ControlLineGraphPoint = {
  index: number
  label: string
  nodeNumber: number | null
  x: number
  y: number
}

export type ControlLineGraphStage = {
  name: string
  controlLines: (number | null)[]
}

export function resolveStageIndex(names: string[], selectedName: string, selectedIndex = -1) {
  if (selectedIndex >= 0 && selectedIndex < names.length && names[selectedIndex] === selectedName) return selectedIndex
  const found = names.findIndex((name) => name === selectedName)
  if (found >= 0) return found
  return names.length ? 0 : -1
}

/**
 * Consecutive nodes that have a finite control-line value.
 * A blank cell ends the current run. Zero stays in the run.
 */
export function buildControlLineSeries(input: {
  labels: string[]
  localX: number[]
  nodeNumbers?: (number | null)[]
  values: (number | null)[]
}) {
  const count = Math.min(input.labels.length, input.localX.length, input.values.length)
  const runs: ControlLineGraphPoint[][] = []
  let current: ControlLineGraphPoint[] = []
  for (let index = 0; index < count; index++) {
    const y = input.values[index]
    const x = input.localX[index]
    if (y == null || !Number.isFinite(y) || x == null || !Number.isFinite(x)) {
      if (current.length) runs.push(current)
      current = []
      continue
    }
    const nodeNumber = input.nodeNumbers?.[index]
    current.push({
      index,
      label: input.labels[index] || "",
      nodeNumber: nodeNumber == null || !Number.isFinite(Number(nodeNumber)) ? null : Number(nodeNumber),
      x,
      y,
    })
  }
  if (current.length) runs.push(current)
  return {
    runs,
    plottedCount: runs.reduce((total, run) => total + run.length, 0),
  }
}

/** Straight segments join only neighboring nodes inside one run. */
export function controlLineSegments(runs: { index: number }[][]) {
  const segments: [number, number][] = []
  for (const run of runs) {
    for (let index = 1; index < run.length; index++) segments.push([run[index - 1].index, run[index].index])
  }
  return segments
}

/**
 * Local X of the piers between the BCM ends.
 * X = direction × (pier station − starting pier station), the same station difference used by Method B.
 */
export function intermediatePierMarks(
  piers: { name?: string; station?: number }[],
  direction: number,
) {
  const rows = piers || []
  if (rows.length < 3) return []
  const start = Number(rows[0]?.station) || 0
  const sign = direction < 0 ? -1 : 1
  return rows.slice(1, -1).map((pier) => ({
    name: String(pier.name || "").trim(),
    x: sign * ((Number(pier.station) || 0) - start),
  }))
}

const SYMMETRIC_Y_LIMITS = [
  1, 2, 3, 5, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 250, 300, 400, 500, 800, 1000,
]

/** Smallest readable symmetric half-range that clears the plotted values with modest padding. */
export function niceSymmetricLimit(maxAbs: number) {
  if (!(maxAbs > 0) || !Number.isFinite(maxAbs)) return 10
  const headroom = Math.min(maxAbs * 0.1, Math.max(maxAbs * 0.025, 0.5))
  const padded = maxAbs + headroom
  for (const limit of SYMMETRIC_Y_LIMITS) {
    if (limit >= padded - 1e-9) return limit
  }
  const power = 10 ** Math.ceil(Math.log10(padded))
  return Number.isFinite(power) ? power : 10
}

export function controlLineRangeValues(
  stages: { controlLines: (number | null)[] }[],
  stageIndex: number,
  allStagesY: boolean,
) {
  if (!allStagesY && stageIndex >= 0 && stages[stageIndex]) return stages[stageIndex].controlLines
  return stages.flatMap((stage) => stage.controlLines)
}

/** Equal positive and negative limits so the zero reference sits at the vertical center. */
export function controlLineYRange(values: (number | null)[]) {
  const finite = values.filter((value): value is number => value != null && Number.isFinite(value))
  if (!finite.length) return { min: -10, max: 10 }
  const maxAbs = Math.max(0, ...finite.map((value) => Math.abs(value)))
  if (maxAbs === 0) return { min: -10, max: 10 }
  const limit = niceSymmetricLimit(maxAbs)
  return { min: -limit, max: limit }
}

export function formatStageGraphTitle(stageName: string) {
  return String(stageName || "").trim() || "Stage"
}

/** Horizontal limits cover the BCM from the starting pier through its length, plus any node or pier outside that span. */
export function controlLineXRange(localX: number[], pierX: number[], bcmLength: number) {
  const values = [0]
  if (Number.isFinite(bcmLength)) values.push(bcmLength)
  for (const value of [...localX, ...pierX]) {
    if (Number.isFinite(value)) values.push(value)
  }
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (!(max > min)) {
    min -= 1
    max += 1
  }
  const pad = (max - min) * 0.02
  return { min: min - pad, max: max + pad }
}

export function axisScale(value: number, min: number, max: number, length: number) {
  if (!(max > min) || !Number.isFinite(value)) return 0
  return ((value - min) / (max - min)) * length
}

export function niceStep(span: number, targetCount: number) {
  const raw = span / Math.max(1, targetCount)
  if (!(raw > 0) || !Number.isFinite(raw)) return 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const fraction = raw / power
  const nice = fraction >= 7.5 ? 10 : fraction >= 3.5 ? 5 : fraction >= 1.5 ? 2 : 1
  return nice * power
}

export function axisTicks(min: number, max: number, targetCount: number) {
  const span = max - min
  if (!(span > 0)) return { step: 1, ticks: [min] }
  const step = niceStep(span, Math.max(2, targetCount))
  const start = Math.ceil((min - step * 1e-9) / step) * step
  const count = Math.floor((max - start) / step + 1e-9)
  const ticks: number[] = []
  for (let index = 0; index <= count; index++) {
    const value = start + index * step
    if (value < min - step * 1e-6 || value > max + step * 1e-6) continue
    ticks.push(Math.abs(value) < step * 1e-6 ? 0 : Number(value.toPrecision(12)))
  }
  return { step, ticks }
}

export function formatAxisTick(value: number, step: number) {
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3
  const text = value.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

export function formatSignedControlLine(value: number) {
  if (!Number.isFinite(value)) return ""
  const text = value.toFixed(3)
  if (Number(text) === 0) return "0.000"
  return value > 0 ? `+${value.toFixed(3)}` : value.toFixed(3)
}

export function controlLineTooltipText(
  point: { label: string; nodeNumber: number | null; x: number; y: number },
  stageName: string,
) {
  const lines = [`Node: ${point.label}`]
  if (point.nodeNumber != null) lines.push(`Node Number: ${point.nodeNumber}`)
  lines.push(`X: ${point.x.toFixed(3)} m`)
  lines.push(`Stage: ${stageName}`)
  lines.push(`Control Line: ${formatSignedControlLine(point.y)} mm`)
  return lines.join("\n")
}

export function graphPlotBox(width: number, height: number) {
  const margin = {
    top: Math.max(36, Math.round(height * 0.1)),
    right: Math.max(18, Math.round(width * 0.03)),
    bottom: Math.max(42, Math.round(height * 0.14)),
    left: Math.max(72, Math.round(width * 0.08)),
  }
  return {
    margin,
    plotWidth: Math.max(1, width - margin.left - margin.right),
    plotHeight: Math.max(1, height - margin.top - margin.bottom),
  }
}

export function controlLineGraphModel(input: {
  labels: string[]
  localX: number[]
  nodeNumbers?: (number | null)[]
  stages: ControlLineGraphStage[]
  selectedName: string
  selectedIndex?: number
  allStagesY: boolean
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
}) {
  const names = input.stages.map((stage) => stage.name)
  const stageIndex = resolveStageIndex(names, input.selectedName, input.selectedIndex ?? -1)
  const stage = stageIndex >= 0 ? input.stages[stageIndex] : undefined
  const series = buildControlLineSeries({
    labels: input.labels,
    localX: input.localX,
    nodeNumbers: input.nodeNumbers,
    values: stage?.controlLines || [],
  })
  const piers = intermediatePierMarks(input.piers, input.direction)
  const yRange = controlLineYRange(controlLineRangeValues(input.stages, stageIndex, input.allStagesY))
  const xRange = controlLineXRange(input.localX, piers.map((pier) => pier.x), input.bcmLength)
  return {
    stageIndex,
    stageName: stage?.name || "",
    stageTitle: formatStageGraphTitle(stage?.name || ""),
    series,
    segments: controlLineSegments(series.runs),
    piers,
    xRange,
    yRange,
  }
}
