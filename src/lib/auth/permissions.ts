import type { UserRole } from "./roles"

export type ExportKind =
  | "survey-fabrication-status"
  | "survey-form-setting-sheet"
  | "setting-out-report"
  | "segment-plan-dxf"
  | "ft-casting-pdf"

export function canViewApplication(_role: UserRole) {
  return true
}

export function canMutateEngineering(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canCreateProjects(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canApproveCasting(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canApproveBcBridge(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canSetBcmVisibility(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canCancelCasting(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canEditSurveyFields(role: UserRole) {
  return role === "SUPERVISOR" || role === "SURVEYOR"
}

export function canSubmitSurvey(role: UserRole) {
  return role === "SUPERVISOR" || role === "SURVEYOR"
}

export function canCancelSurvey(role: UserRole) {
  return role === "SUPERVISOR" || role === "SURVEYOR"
}

export function canManageUsers(role: UserRole) {
  return role === "SUPERVISOR"
}

export function canExport(kind: ExportKind, role: UserRole) {
  if (role === "VIEWER") return false
  if (role === "SUPERVISOR") return true
  return kind === "survey-fabrication-status" || kind === "survey-form-setting-sheet"
}

export function engineeringReadOnly(role: UserRole) {
  return role !== "SUPERVISOR"
}

export function isViewer(role: UserRole) {
  return role === "VIEWER"
}

export function isSurveyor(role: UserRole) {
  return role === "SURVEYOR"
}

/** Viewer and Surveyor: engineering screens are view-only; Surveyor may act in Survey Submission only. */
export function isEngineeringViewOnly(role: UserRole) {
  return role === "VIEWER" || role === "SURVEYOR"
}

/** Toolbar actions that persist engineering data (Apply, Add, Delete, Import, Create, approvals). */
export function showEngineeringMutationUi(role: UserRole) {
  return role === "SUPERVISOR"
}

/** Setting Out, DXF, F/T PDF, and other engineering exports (not Cast & Survey PDFs). */
export function showEngineeringExportUi(role: UserRole) {
  return role === "SUPERVISOR"
}

/** Fabrication Status Summary and Form Setting Sheet on Survey Submission. */
export function showSurveyPanelExportUi(role: UserRole) {
  return canExport("survey-fabrication-status", role)
}

export function showAnyExportUi(role: UserRole) {
  return showEngineeringExportUi(role) || showSurveyPanelExportUi(role)
}