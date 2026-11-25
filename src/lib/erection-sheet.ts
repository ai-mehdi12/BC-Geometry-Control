import type { SettingOutTable, SettingOutTriple } from "./setting-out"

/** Survey-point header order. Center stays between West and East. */
export const ERECTION_SIDES = ["West", "Center", "East"] as const

/**
 * Read-only sheet rows, in display order. There is no survey-correction row.
 * `span: "node"` draws one cell across West, Center, and East.
 * `itemRows` is 2 when the Item name covers the vertical and lateral lines.
 */
export const ERECTION_ROWS = [
  { key: "station", item: "1. Station", itemRows: 1, description: "Longitudinal (X)", unit: "m", shade: "design", span: "node" },
  { key: "theoretical", item: "2. Theoretical Elevation", itemRows: 1, description: "Vertical (Z)", unit: "m", shade: "design", span: "point" },
  { key: "controlLine", item: "3. Control Line Value", itemRows: 1, description: "Vertical (Z)", unit: "mm", shade: "design", span: "node" },
  { key: "targetZ", item: "4. Target Elevation", itemRows: 2, description: "Vertical (Z)", unit: "m", shade: "target", span: "point" },
  { key: "targetY", item: "", itemRows: 0, description: "Lateral (Y)", unit: "m", shade: "target", span: "point" },
  { key: "surveyZ", item: "5. Survey", itemRows: 2, description: "Vertical (Z)", unit: "m", shade: "survey", span: "point" },
  { key: "surveyY", item: "", itemRows: 0, description: "Lateral (Y)", unit: "m", shade: "survey", span: "point" },
  { key: "errorZ", item: "6. Erection Error", itemRows: 2, description: "Vertical (Z)", unit: "mm", shade: "error", span: "point" },
  { key: "errorY", item: "", itemRows: 0, description: "Lateral (Y)", unit: "mm", shade: "error", span: "point" },
  { key: "temperature", item: "7. Temperature", itemRows: 1, description: "For record", unit: "°C", shade: "record", span: "node" },
  { key: "date", item: "8. Survey Date", itemRows: 1, description: "For record", unit: "Date", shade: "record", span: "node" },
  { key: "stage", item: "9. Construction Stage", itemRows: 1, description: "Construction Stage", unit: "—", shade: "record", span: "node" },
] as const

export type ErectionRowKey = (typeof ERECTION_ROWS)[number]["key"]

export type ErectionSurveyPoint = {
  verticalZ: number | null
  lateralY: number | null
}

/**
 * One approved survey for one node. The stage and control line are fixed on this record.
 * A later control-line edit does not rewrite a record that is already here.
 */
export type ErectionSurveyRecord = {
  recordId?: string
  nodeId: string
  stageId: string
  stageName: string
  controlLineMm: number | null
  /** Camber-free base elevation fixed at submission, in metres. */
  baseElevation?: number | null
  center: ErectionSurveyPoint
  east: ErectionSurveyPoint
  west: ErectionSurveyPoint
  temperatureC: number | null
  surveyedOn: string
  /** Fixed at submission. When present, a later setting-out change does not move this target. */
  targetZ?: ErectionTriple | null
  targetY?: ErectionTriple | null
}

export type ErectionTriple = { center: number | null; east: number | null; west: number | null }

export type ErectionNode = {
  id: string
  label: string
  stationX: number | null
  theoreticalZ: ErectionTriple
  controlLineMm: number | null
  stageId: string
  stageName: string
  targetZ: ErectionTriple
  targetY: ErectionTriple
  surveyZ: ErectionTriple
  surveyY: ErectionTriple
  errorZ: ErectionTriple
  errorY: ErectionTriple
  temperatureC: number | null
  surveyedOn: string
}

export type ErectionSheet = {
  nodes: ErectionNode[]
}

function finite(value: number | null | undefined): number | null {
  return value == null || !Number.isFinite(value) ? null : value
}

function triple(center: number | null, east: number | null, west: number | null): ErectionTriple {
  return { center, east, west }
}

function emptyTriple(): ErectionTriple {
  return triple(null, null, null)
}

function sideZ(point: SettingOutTriple | undefined): number | null {
  return finite(point?.z)
}

function sideY(point: SettingOutTriple | undefined, ready: boolean): number | null {
  if (!ready) return null
  return finite(point?.y)
}

/** Target Z uses the adjusted setting-out elevation and the survey record's fixed control line. */
export function targetElevationM(settingOutZ: number | null, controlLineMm: number | null): number | null {
  const z = finite(settingOutZ)
  const line = finite(controlLineMm)
  if (z == null || line == null) return null
  return z + line / 1000
}

/** Vertical and lateral erection error, in millimetres. Positive means the target is above or to the positive side of the survey. */
export function erectionErrorMm(target: number | null, measured: number | null): number | null {
  const left = finite(target)
  const right = finite(measured)
  if (left == null || right == null) return null
  return (left - right) * 1000
}

function mapTriple(point: ErectionTriple, convert: (value: number | null) => number | null): ErectionTriple {
  return triple(convert(point.center), convert(point.east), convert(point.west))
}

/**
 * Approved geometry sheet for one BCM.
 * Survey cells stay blank until an approved record is supplied for that node id.
 * Records for other BCMs or unknown nodes are ignored.
 */
export function buildErectionSheet(input: {
  ids: string[]
  labels: string[]
  stationX: number[]
  settingOut: SettingOutTable
  surveys?: ErectionSurveyRecord[] | null
}): ErectionSheet {
  const byId = new Map<string, ErectionSurveyRecord>()
  for (const record of input.surveys || []) {
    const id = String(record?.nodeId || "").trim()
    if (id) byId.set(id, record)
  }
  const settingById = new Map(input.settingOut.nodes.map((node) => [node.id, node]))
  const nodes = input.ids.map((id, index) => {
    const setting = settingById.get(id)
    const survey = byId.get(id)
    const stationX = finite(input.stationX[index])
    const theoreticalZ = triple(sideZ(setting?.global.center), sideZ(setting?.global.east), sideZ(setting?.global.west))
    const ready = Boolean(setting?.localReady && setting.local)
    const targetY = triple(
      sideY(setting?.local?.center, ready),
      sideY(setting?.local?.east, ready),
      sideY(setting?.local?.west, ready),
    )
    const controlLineMm = survey ? finite(survey.controlLineMm) : null
    const storedBase = survey && survey.baseElevation != null && Number.isFinite(survey.baseElevation) ? survey.baseElevation : null
    const targetZ = !survey
      ? emptyTriple()
      : storedBase != null
        ? triple(
            targetElevationM(storedBase, controlLineMm),
            targetElevationM(storedBase, controlLineMm),
            targetElevationM(storedBase, controlLineMm),
          )
        : survey.targetZ
          ? triple(finite(survey.targetZ.center), finite(survey.targetZ.east), finite(survey.targetZ.west))
          : mapTriple(theoreticalZ, (z) => targetElevationM(z, controlLineMm))
    const storedTargetY = survey?.targetY
      ? triple(finite(survey.targetY.center), finite(survey.targetY.east), finite(survey.targetY.west))
      : null
    const shownTargetY = !survey ? emptyTriple() : storedTargetY || targetY
    const surveyZ = survey
      ? triple(finite(survey.center?.verticalZ), finite(survey.east?.verticalZ), finite(survey.west?.verticalZ))
      : emptyTriple()
    const surveyY = survey
      ? triple(finite(survey.center?.lateralY), finite(survey.east?.lateralY), finite(survey.west?.lateralY))
      : emptyTriple()
    return {
      id,
      label: String(input.labels[index] ?? setting?.label ?? "").trim(),
      stationX,
      theoreticalZ,
      controlLineMm,
      stageId: survey ? String(survey.stageId || "") : "",
      stageName: survey ? String(survey.stageName || "") : "",
      targetZ,
      targetY: shownTargetY,
      surveyZ,
      surveyY,
      errorZ: triple(
        erectionErrorMm(targetZ.center, surveyZ.center),
        erectionErrorMm(targetZ.east, surveyZ.east),
        erectionErrorMm(targetZ.west, surveyZ.west),
      ),
      errorY: triple(
        erectionErrorMm(shownTargetY.center, surveyY.center),
        erectionErrorMm(shownTargetY.east, surveyY.east),
        erectionErrorMm(shownTargetY.west, surveyY.west),
      ),
      temperatureC: survey ? finite(survey.temperatureC) : null,
      surveyedOn: survey ? String(survey.surveyedOn || "") : "",
    }
  })
  return { nodes }
}
