/**
 * Visualization of the Center cells already shown on erection-sheet row 6.
 * These functions do not calculate erection error.
 */
import {
  buildControlLineSeries,
  controlLineSegments,
  controlLineXRange,
  formatSignedControlLine,
  intermediatePierMarks,
  niceSymmetricLimit,
} from "./control-line-graph"
import { buildErectionSheet, type ErectionSurveyRecord } from "./erection-sheet"
import { cantileverPredecessor, type FtSequenceNode } from "./form-traveller"
import { elevationPiers } from "./segment-elevation"
import type { SettingOutTable } from "./setting-out"
import { chosenErectionRecords } from "./survey-submission"

/** Fabrication tolerance drawn on erection alignment graphs and the status summary. */
export const FABRICATION_TOLERANCE_MM = 20

const WITHIN_TOLERANCE_PDF = "Satisfies the fabrication tolerance of ±20 mm"
const EXCEEDS_TOLERANCE_PDF = "Exceeds ±20 mm tolerance — correction required for next casting"
const NO_TOLERANCE_DATA_PDF = "No submitted survey data available for assessment."

const WITHIN_TOLERANCE_UI = "Satisfies the fabrication tolerance of ±20 mm"
const EXCEEDS_TOLERANCE_UI = "Exceeds fabrication tolerance of ±20 mm — correction required for next casting"
const NO_TOLERANCE_DATA_UI = "No submitted survey data available"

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

/** Row 6 Center erection error for plotting: submitted rows only; blank stays blank (no invented zero). */
export function erectionGraphPlottableCenter(error: unknown, surveyedOn: string) {
  if (!String(surveyedOn || "").trim()) return null
  return finiteCenterError(error)
}

/** Submitted center errors only. A blank cell is ignored and is not read as zero. */
export function fabricationToleranceAssessment(errors: unknown[]): { state: "within" | "exceeds" | "none"; text: string } {
  const values = (errors || []).map(finiteCenterError).filter((value): value is number => value != null)
  if (!values.length) return { state: "none", text: NO_TOLERANCE_DATA_PDF }
  if (values.some((value) => Math.abs(value) > FABRICATION_TOLERANCE_MM)) return { state: "exceeds", text: EXCEEDS_TOLERANCE_PDF }
  return { state: "within", text: WITHIN_TOLERANCE_PDF }
}

export function erectionToleranceAssessmentForPanel(errors: (number | null)[]) {
  const values = errors.filter((value): value is number => value != null)
  if (!values.length) return { state: "none" as const, text: NO_TOLERANCE_DATA_UI }
  if (values.some((value) => Math.abs(value) > FABRICATION_TOLERANCE_MM)) return { state: "exceeds" as const, text: EXCEEDS_TOLERANCE_UI }
  return { state: "within" as const, text: WITHIN_TOLERANCE_UI }
}

/**
 * Symmetric display range for fabrication tolerance graphs.
 * ±20 mm stays on the page, and a larger measured error is not clipped.
 */
export function fabricationDisplayRange(errors: unknown[]) {
  const values = (errors || []).map(finiteCenterError).filter((value): value is number => value != null)
  const maxAbs = Math.max(FABRICATION_TOLERANCE_MM, ...values.map((value) => Math.abs(value)))
  const limit = niceSymmetricLimit(maxAbs)
  return { min: -limit, max: limit }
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

export type ErectionGraphContext = {
  ids: string[]
  labels: string[]
  stationX: (number | null)[]
  settingOut: SettingOutTable
  records: ErectionSurveyRecord[]
  referenceNodeIds?: string[]
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
}

function centerErrorFromRecord(context: ErectionGraphContext, record: ErectionSurveyRecord, errorKind: "vertical" | "lateral") {
  const index = context.ids.indexOf(record.nodeId)
  if (index < 0) return null
  const sheet = buildErectionSheet({
    ids: context.ids,
    labels: context.labels,
    stationX: context.stationX,
    settingOut: context.settingOut,
    surveys: [record],
  })
  const node = sheet.nodes[index]
  const raw = errorKind === "vertical" ? node.errorZ.center : node.errorY.center
  return erectionGraphPlottableCenter(raw, record.surveyedOn)
}

/** Latest submitted survey per node — Row 6 Center values for the tolerance sentence. */
export function erectionLatestSurveyToleranceValues(context: ErectionGraphContext, errorKind: "vertical" | "lateral") {
  const values: number[] = []
  for (const record of chosenErectionRecords(context.records)) {
    const center = centerErrorFromRecord(context, record, errorKind)
    if (center != null) values.push(center)
  }
  return values
}

export function erectionLatestSurveyToleranceAssessment(context: ErectionGraphContext, errorKind: "vertical" | "lateral") {
  return erectionToleranceAssessmentForPanel(erectionLatestSurveyToleranceValues(context, errorKind))
}

function pointFromRecord(context: ErectionGraphContext, record: ErectionSurveyRecord, errorKind: "vertical" | "lateral") {
  const index = context.ids.indexOf(record.nodeId)
  if (index < 0) return null
  const station = context.stationX[index]
  if (station == null || !Number.isFinite(station)) return null
  const y = centerErrorFromRecord(context, record, errorKind)
  if (y == null) return null
  return {
    index,
    label: context.labels[index] || "",
    x: station,
    y,
    stageName: String(record.stageName || ""),
    surveyedOn: String(record.surveyedOn || ""),
  } satisfies ErectionErrorPoint
}

/** Every approved survey snapshot with a valid Center Row 6 error (markers on the graph). */
export function erectionGraphSurveyPoints(context: ErectionGraphContext, errorKind: "vertical" | "lateral") {
  const points: ErectionErrorPoint[] = []
  for (const record of context.records) {
    const point = pointFromRecord(context, record, errorKind)
    if (point) points.push(point)
  }
  return points.sort((left, right) => left.index - right.index || left.surveyedOn.localeCompare(right.surveyedOn))
}

/** One Center Row 6 point per node (latest submission) for connection lines. */
export function erectionGraphLatestPointPerNode(context: ErectionGraphContext, errorKind: "vertical" | "lateral") {
  const byIndex = new Map<number, ErectionErrorPoint>()
  for (const record of chosenErectionRecords(context.records)) {
    const point = pointFromRecord(context, record, errorKind)
    if (point) byIndex.set(point.index, point)
  }
  return byIndex
}

function flushLineRun(runs: ErectionErrorPoint[][], run: ErectionErrorPoint[]) {
  if (run.length >= 2) runs.push(run)
}

function sequenceNodes(context: ErectionGraphContext): FtSequenceNode[] {
  const nodes: FtSequenceNode[] = []
  for (let index = 0; index < context.ids.length; index++) {
    const station = context.stationX[index]
    if (station == null || !Number.isFinite(station)) continue
    nodes.push({
      id: context.ids[index],
      label: context.labels[index] || "",
      station,
    })
  }
  return nodes
}

function cantileverChildren(context: ErectionGraphContext) {
  const sequence = sequenceNodes(context)
  const roots = new Set((context.referenceNodeIds || []).map((id) => String(id || "").trim()).filter(Boolean))
  const localPiers = elevationPiers(context.piers, context.direction, context.bcmLength).map((pier) => ({ station: pier.x }))
  const predecessor = new Map<string, string>()
  for (const node of sequence) {
    if (roots.has(node.id)) continue
    const previous = cantileverPredecessor(sequence, localPiers, node.id)
    const sole =
      previous.candidateIds.length === 1 && roots.has(previous.candidateIds[0]) ? previous.candidateIds[0] : null
    const parentId = previous.existingId || sole
    if (parentId && parentId !== node.id) predecessor.set(node.id, parentId)
  }
  const children = new Map<string, FtSequenceNode[]>()
  for (const node of sequence) {
    const parentId = predecessor.get(node.id)
    if (!parentId) continue
    const list = children.get(parentId) || []
    list.push(node)
    children.set(parentId, list)
  }
  for (const list of children.values()) list.sort((left, right) => left.station - right.station)
  return children
}

function lineRunsAlongCantilevers(
  context: ErectionGraphContext,
  pointsByIndex: Map<number, ErectionErrorPoint>,
  children: Map<string, FtSequenceNode[]>,
  roots: string[],
) {
  const pointsById = new Map<string, ErectionErrorPoint>()
  for (const [index, point] of pointsByIndex) pointsById.set(context.ids[index], point)

  const runs: ErectionErrorPoint[][] = []
  const walk = (nodeId: string, prefix: ErectionErrorPoint[], seen: Set<string>) => {
    if (seen.has(nodeId)) return
    seen.add(nodeId)
    const plotted = pointsById.get(nodeId)
    let carried = prefix
    if (plotted) carried = [...prefix, plotted]
    else if (prefix.length) {
      flushLineRun(runs, prefix)
      carried = []
    }
    const kids = children.get(nodeId) || []
    if (!kids.length) {
      flushLineRun(runs, carried)
      seen.delete(nodeId)
      return
    }
    for (const child of kids) walk(child.id, carried, seen)
    seen.delete(nodeId)
  }
  for (const root of roots) {
    if (!children.has(root) && !pointsById.has(root)) continue
    walk(root, [], new Set())
  }
  return runs
}

/** Layout-order fallback when pier references are not configured. */
function lineRunsByLayoutOrder(context: ErectionGraphContext, pointsByIndex: Map<number, ErectionErrorPoint>) {
  const indices = [...pointsByIndex.keys()].sort((a, b) => a - b)
  if (!indices.length) return []
  const runs: ErectionErrorPoint[][] = []
  let current: ErectionErrorPoint[] = [pointsByIndex.get(indices[0])!]
  for (let cursor = 1; cursor < indices.length; cursor++) {
    const prev = indices[cursor - 1]
    const next = indices[cursor]
    if (next - prev > 1) {
      flushLineRun(runs, current)
      current = []
    }
    current.push(pointsByIndex.get(next)!)
  }
  flushLineRun(runs, current)
  return runs
}

/**
 * Red polylines join consecutive surveyed nodes along each pier cantilever.
 * Unsurveyed joints break the line; separate pier arms never share one run.
 */
export function erectionGraphLineRuns(context: ErectionGraphContext, pointsByIndex: Map<number, ErectionErrorPoint>) {
  const roots = (context.referenceNodeIds || []).map((id) => String(id || "").trim()).filter(Boolean)
  if (!roots.length) return lineRunsByLayoutOrder(context, pointsByIndex)
  const children = cantileverChildren(context)
  const runs = lineRunsAlongCantilevers(context, pointsByIndex, children, roots)
  return runs.length ? runs : lineRunsByLayoutOrder(context, pointsByIndex)
}

/** Alignment graphs for the erection sheet: all historical center errors, construction-order runs. */
export function erectionAlignmentGraphModel(context: ErectionGraphContext, errorKind: "vertical" | "lateral") {
  const points = erectionGraphSurveyPoints(context, errorKind)
  const latestByNode = erectionGraphLatestPointPerNode(context, errorKind)
  const runs = erectionGraphLineRuns(context, latestByNode)
  const stationX = context.stationX.map((value) => (value != null && Number.isFinite(value) ? value : Number.NaN))
  const piers = intermediatePierMarks(context.piers, context.direction)
  return {
    markers: points,
    runs,
    segments: controlLineSegments(runs),
    plottedCount: points.length,
    piers,
    xRange: controlLineXRange(stationX, piers.map((pier) => pier.x), context.bcmLength),
    yRange: fabricationDisplayRange(points.map((point) => point.y)),
    stageTitle: erectionGraphStageTitle(points.map((point) => point.stageName)),
  }
}

/** Latest-record sheet row used by the Fabrication Status Summary PDF. */
export function erectionErrorGraphModel(input: {
  labels: string[]
  stationX: (number | null)[]
  centerErrors: unknown[]
  stageNames: string[]
  surveyedOn: string[]
  piers: { name?: string; station?: number }[]
  direction: number
  bcmLength: number
  ids?: string[]
  referenceNodeIds?: string[]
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
    yRange: fabricationDisplayRange(values.filter((value): value is number => value != null)),
    stageTitle: erectionGraphStageTitle(input.stageNames),
  }
}
