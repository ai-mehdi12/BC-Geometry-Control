import assert from "node:assert/strict"
import test from "node:test"
import {
  canApproveBcBridge,
  canSetBcmVisibility,
  canApproveCasting,
  canCancelSurvey,
  canCreateProjects,
  canEditSurveyFields,
  canExport,
  canManageUsers,
  canMutateEngineering,
  canSubmitSurvey,
  engineeringReadOnly,
  isEngineeringViewOnly,
  isSurveyor,
  isViewer,
  showAnyExportUi,
  showEngineeringExportUi,
  showEngineeringMutationUi,
  showSurveyPanelExportUi,
} from "../src/lib/auth/permissions"
import { authorizeCastingApproval, authorizeCastingCancellation } from "../src/lib/casting-approval"
import { surveyCancellationAuthorized, surveySubmitAuthorized } from "../src/lib/survey-submission"

test("supervisor has full engineering and export rights", () => {
  assert.equal(canMutateEngineering("SUPERVISOR"), true)
  assert.equal(canCreateProjects("SUPERVISOR"), true)
  assert.equal(canManageUsers("SUPERVISOR"), true)
  assert.equal(canExport("segment-plan-dxf", "SUPERVISOR"), true)
  assert.equal(engineeringReadOnly("SUPERVISOR"), false)
  assert.equal(authorizeCastingApproval({ userId: "u1" }, "SUPERVISOR").ok, true)
  assert.equal(canApproveBcBridge("SUPERVISOR"), true)
  assert.equal(canSetBcmVisibility("SUPERVISOR"), true)
})

test("surveyor is read-only outside survey submission", () => {
  assert.equal(engineeringReadOnly("SURVEYOR"), true)
  assert.equal(isEngineeringViewOnly("SURVEYOR"), true)
  assert.equal(isEngineeringViewOnly("VIEWER"), true)
  assert.equal(isSurveyor("SURVEYOR"), true)
  assert.equal(showEngineeringMutationUi("SURVEYOR"), false)
  assert.equal(showEngineeringExportUi("SURVEYOR"), false)
  assert.equal(showSurveyPanelExportUi("SURVEYOR"), true)
  assert.equal(canEditSurveyFields("SURVEYOR"), true)
  assert.equal(canSubmitSurvey("SURVEYOR"), true)
  assert.equal(canCancelSurvey("SURVEYOR"), true)
  assert.equal(canExport("survey-form-setting-sheet", "SURVEYOR"), true)
  assert.equal(canExport("setting-out-report", "SURVEYOR"), false)
  assert.equal(canExport("segment-plan-dxf", "SURVEYOR"), false)
  assert.equal(authorizeCastingApproval({ userId: "u1" }, "SURVEYOR").ok, false)
  assert.equal(canApproveBcBridge("SURVEYOR"), false)
  assert.equal(canSetBcmVisibility("SURVEYOR"), false)
  assert.equal(surveySubmitAuthorized("SURVEYOR").ok, true)
  assert.equal(surveyCancellationAuthorized({ bcmKey: "k", nodeId: "n" }, "SURVEYOR").ok, true)
})

test("viewer cannot mutate, export, or manage users", () => {
  assert.equal(canMutateEngineering("VIEWER"), false)
  assert.equal(canEditSurveyFields("VIEWER"), false)
  assert.equal(canManageUsers("VIEWER"), false)
  assert.equal(canExport("survey-fabrication-status", "VIEWER"), false)
  assert.equal(isViewer("VIEWER"), true)
  assert.equal(isViewer("SUPERVISOR"), false)
  assert.equal(showEngineeringMutationUi("VIEWER"), false)
  assert.equal(showEngineeringMutationUi("SUPERVISOR"), true)
  assert.equal(showAnyExportUi("VIEWER"), false)
  assert.equal(showAnyExportUi("SUPERVISOR"), true)
  assert.equal(showSurveyPanelExportUi("VIEWER"), false)
  assert.equal(showEngineeringExportUi("VIEWER"), false)
  assert.equal(showAnyExportUi("SURVEYOR"), true)
  assert.equal(showEngineeringExportUi("SUPERVISOR"), true)
  assert.equal(surveySubmitAuthorized("VIEWER").ok, false)
  assert.equal(surveyCancellationAuthorized({ bcmKey: "k", nodeId: "n" }, "VIEWER").ok, false)
  assert.equal(authorizeCastingCancellation({ userId: "u1" }, "VIEWER").ok, false)
  assert.equal(canApproveBcBridge("VIEWER"), false)
  assert.equal(canSetBcmVisibility("VIEWER"), false)
})