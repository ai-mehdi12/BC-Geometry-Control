/**
 * Display values for the form setting coordinate sheet.
 * These functions copy station and F/T target values. They do not calculate them.
 */

import type { FtTriple } from "./form-traveller"

export type FormSettingSnapshot = {
  pier: string
  segment: string
  /** SETTING-OUT VALUES X column in metres. New approvals store global X per side; older snapshots may store erection station. */
  x: FtTriple
  /** SETTING-OUT VALUES Y column in metres. New approvals store global Y per side; older snapshots may store local lateral Y. */
  y: FtTriple
  /** SETTING-OUT VALUES Z column in metres (F/T setting target Z). */
  z: FtTriple
}

export type FormSettingAdjustmentSource = {
  settingOutZ: FtTriple
  settingOutY: FtTriple
  siteZ: FtTriple
  siteY: FtTriple
  wetConcreteZ: FtTriple
}

function centerNumber(value: number | null | undefined, digits: number) {
  if (value == null || !Number.isFinite(value)) return ""
  const text = value.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

/** Center column only, for the compact adjustments block beside the traveller drawing. */
export function formSettingAdjustmentTableBody(source: FormSettingAdjustmentSource) {
  return [
    ["Setting Out", "Vertical Z", "m", centerNumber(source.settingOutZ.center, 4)],
    ["", "Lateral Y", "m", centerNumber(source.settingOutY.center, 4)],
    ["Site Adjustment", "Vertical Z", "mm", centerNumber(source.siteZ.center, 3)],
    ["", "Lateral Y", "mm", centerNumber(source.siteY.center, 3)],
    ["F/T Deflection by WC", "Vertical Z", "mm", centerNumber(source.wetConcreteZ.center, 3)],
  ] as const
}

export type FormSettingAdjustmentPdfSource = {
  /** Approved Setting Out local X (m) at Center for the cast segment. */
  stationLocalXCenter: number | null
  settingOutZ: FtTriple
  siteZ: FtTriple
  wetConcreteZ: FtTriple
}

/** Form Setting Coordinate PDF only: Item | Unit | Center, vertical values at Center. */
export function formSettingAdjustmentPdfTableBody(source: FormSettingAdjustmentPdfSource) {
  return [
    ["Station (X)", "m", centerNumber(source.stationLocalXCenter, 4)],
    ["Setting Out Z", "m", centerNumber(source.settingOutZ.center, 4)],
    ["Site Adjustment Z", "mm", centerNumber(source.siteZ.center, 3)],
    ["F/T Deflection by WC", "mm", centerNumber(source.wetConcreteZ.center, 3)],
  ] as const
}

const EMPTY: FtTriple = { west: null, center: null, east: null }

/** Pier identity carried by the segment label, for example P2-S00 belongs to P2. */
export function formSettingPierName(segmentLabel: string) {
  const label = String(segmentLabel || "").trim()
  if (!label) return ""
  return label.split(/[-_\s]/)[0] || label
}

export function formSettingPierHeading(segmentLabel: string) {
  const name = formSettingPierName(segmentLabel)
  if (!name) return ""
  return /^pier\b/i.test(name) ? name : `Pier ${name}`
}

/** One erection-sheet station is shown for West, Center, and East. A missing station stays blank. */
export function formSettingX(station: number | null | undefined): FtTriple {
  if (typeof station !== "number" || !Number.isFinite(station)) return { ...EMPTY }
  return { west: station, center: station, east: station }
}

/** On-screen A/B/C table and new approval snapshots: F/T Setting Target global X/Y plus approved target Z. */
export function formSettingSheetTargetTable(input: {
  globalX: FtTriple
  globalY: FtTriple
  targetZ: FtTriple
}): Pick<FormSettingSnapshot, "x" | "y" | "z"> {
  return {
    x: { west: input.globalX.west, center: input.globalX.center, east: input.globalX.east },
    y: { west: input.globalY.west, center: input.globalY.center, east: input.globalY.east },
    z: { west: input.targetZ.west, center: input.targetZ.center, east: input.targetZ.east },
  }
}

const ABC_SIDES = ["west", "center", "east"] as const

/** Four-decimal strings for A/B/C rows, matching the Form Setting Coordinate sheet and PDF table. */
export function formSettingSheetDisplayValues(coords: Pick<FormSettingSnapshot, "x" | "y" | "z">) {
  const cell = (value: number | null) => {
    if (value == null || !Number.isFinite(value)) return ""
    const text = value.toFixed(4)
    return Number(text) === 0 ? (0).toFixed(4) : text
  }
  return ABC_SIDES.map((side) => ({
    name: side === "west" ? "A" : side === "center" ? "B" : "C",
    x: cell(coords.x[side]),
    y: cell(coords.y[side]),
    z: cell(coords.z[side]),
  }))
}

export function formSettingDate(approvedAt: string | null | undefined, approved: boolean) {
  if (!approved) return "Pending Approval"
  const match = String(approvedAt || "").match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : String(approvedAt || "")
}

/** Screen display for casting approval (MM/DD/YYYY). Stored `approvedAt` values are unchanged. */
export function formatCastingApprovalDateDisplay(approvedAt: string | null | undefined) {
  const match = String(approvedAt || "").match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[2]}/${match[3]}/${match[1]}` : String(approvedAt || "").trim()
}

/**
 * Coordinates printed on the sheet.
 * A stored approval snapshot is used as saved. An older approval without one
 * prints the pier, station, and targets already shown on the sheet, and that
 * fill is not written back over the historical record.
 */
export function formSettingForExport(stored: FormSettingSnapshot | null, displayed: FormSettingSnapshot): FormSettingSnapshot {
  if (stored) return stored
  return {
    pier: displayed.pier,
    segment: displayed.segment,
    x: displayed.x,
    y: displayed.y,
    z: displayed.z,
  }
}

export function formSettingPdfFilename(segment: string, revision: number) {
  const part = String(segment || "").trim().replace(/[^\w.+-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "segment"
  const rev = Math.max(0, Math.trunc(Number(revision) || 0))
  return `Form_Setting_Coordinate_${part}_Rev${String(rev).padStart(2, "0")}.pdf`
}
