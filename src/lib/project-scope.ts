import { picture, type AppState } from "./model"

export const NO_SAVED_PROJECTS = "No saved projects available. Please create and save a project in Preparation for Casting."
export const NO_APPROVED_BC_BRIDGES =
  "No approved BC bridges available. Complete and approve a BCM in Preparation for Casting."
export const NO_BCM_GROUPS = "No BCM groups are defined for the selected project and package."
export const SELECT_VALID_PROJECT = "Select a valid saved project."
export const SELECT_PACKAGE = "Select a package for this project."
export const SELECT_BCM = "Select a BCM."
export const LOADING_PROJECT = "Loading the selected project."

export type ScopeRecord = {
  id: string
  name: string
  packageName: string
}

/** BCM labels for one saved project, in pier-group order. An undefined alignment contributes none. */
export function bcmLabelsFor(state: AppState): string[] {
  const view = picture(state)
  const labels: string[] = []
  for (let index = 0; index <= view.maxStart && view.laid.piers.length; index++) {
    const end = view.laid.piers[Math.min(index + 3, view.laid.piers.length - 1)]
    const start = String(view.laid.piers[index]?.name || "").trim()
    const finish = String(end?.name || "").trim()
    if (!start || !finish) continue
    labels.push(`${start} to ${finish}`)
  }
  return labels
}

export function projectNames(records: ScopeRecord[]): string[] {
  const names: string[] = []
  for (const record of records) {
    const name = record.name.trim()
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

/** Packages saved for one project name. A repeated package keeps the first record. */
export function packagesFor(records: ScopeRecord[], projectName: string): ScopeRecord[] {
  const name = projectName.trim()
  const seen = new Set<string>()
  const packages: ScopeRecord[] = []
  for (const record of records) {
    if (record.name.trim() !== name) continue
    const packageName = record.packageName.trim()
    if (!packageName || seen.has(packageName)) continue
    seen.add(packageName)
    packages.push({ ...record, name: record.name.trim(), packageName })
  }
  return packages
}

/** Casting Control and Cast & Survey. An unapproved saved BCM is not a valid selection. */
export function downstreamScopeNotice(input: {
  catalogReady: boolean
  scopesReady: boolean
  approvedProjectCount: number
  projectName: string
  projectAvailable: boolean
  packageName: string
  approvedBcmCount: number
  bcmSelected: boolean
  pending: boolean
}): string | null {
  if (!input.catalogReady) return null
  if (!input.scopesReady || input.pending) return LOADING_PROJECT
  if (input.approvedProjectCount === 0) return NO_APPROVED_BC_BRIDGES
  if (!input.projectName || !input.projectAvailable) return SELECT_VALID_PROJECT
  if (!input.packageName) return SELECT_PACKAGE
  if (input.approvedBcmCount === 0) return NO_APPROVED_BC_BRIDGES
  if (!input.bcmSelected) return SELECT_BCM
  return null
}

export function scopeNotice(input: {
  catalogReady: boolean
  projectCount: number
  projectName: string
  projectAvailable: boolean
  packageName: string
  bcmCount: number
  bcmSelected: boolean
  pending: boolean
}): string | null {
  if (!input.catalogReady) return null
  if (input.projectCount === 0) return NO_SAVED_PROJECTS
  if (input.pending) return LOADING_PROJECT
  if (!input.projectName || !input.projectAvailable) return SELECT_VALID_PROJECT
  if (!input.packageName) return SELECT_PACKAGE
  if (input.bcmCount === 0) return NO_BCM_GROUPS
  if (!input.bcmSelected) return SELECT_BCM
  return null
}
