/**
 * Display values for the form setting coordinate sheet.
 * These functions copy station and F/T target values. They do not calculate them.
 */

import type { FtTriple } from "./form-traveller"

export type FormSettingSnapshot = {
  pier: string
  segment: string
  x: FtTriple
  y: FtTriple
  z: FtTriple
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

export function formSettingDate(approvedAt: string | null | undefined, approved: boolean) {
  if (!approved) return "Pending Approval"
  const match = String(approvedAt || "").match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : String(approvedAt || "")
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
