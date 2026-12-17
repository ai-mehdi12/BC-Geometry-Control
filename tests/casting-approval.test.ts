import assert from "node:assert/strict"
import test from "node:test"
import {
  UNASSIGNED_ACTOR,
  approveCastingRecord,
  approvedSurveyStage,
  authorizeCastingApproval,
  authorizeCastingCancellation,
  cancelCastingApproval,
  castingApprovalGate,
  lostActiveCastingApprovals,
  castingApprovalsFor,
  defaultCastingApprovals,
  formTravellerChangeBlocked,
  ftCastingPdfFilename,
  normalizeCastingApprovals,
  officialCastingPdf,
  type CastingApprovalState,
  type CastingHistory,
} from "../src/lib/casting-approval"
import { formSettingSheetPdf, ftCastingPdf, NO_APPROVED_FORM_SETTING_SHEET } from "../src/lib/ft-casting-report"
import {
  formSettingAdjustmentPdfTableBody,
  formSettingForExport,
  formSettingPdfFilename,
  formSettingPierHeading,
  formSettingSheetDisplayValues,
  formSettingSheetTargetTable,
  formSettingX,
} from "../src/lib/form-setting-sheet"
import { ftDisplayTargetGlobalX, ftDisplayTargetGlobalY } from "../src/lib/form-traveller"
import { approveFormTraveller, defaultFormTraveller, type FtRecord, type FtState, type FtTriple } from "../src/lib/form-traveller"
import { applyProject, applySaved, approvedPayload, freshState } from "../src/lib/model"

const zero: FtTriple = { west: 0, center: 0, east: 0 }
const settingZ: FtTriple = { west: 25.227, center: 25.227, east: 25.227 }
const settingY: FtTriple = { west: -4.25, center: 0, east: 4.25 }
const history: CastingHistory = {
  targetZ: { west: 25.68, center: 25.68, east: 25.68 },
  targetY: { west: -4.25, center: 0, east: 4.25 },
  surveyZ: { west: 25.68, center: 25.68, east: 25.68 },
  surveyY: { west: -4.25, center: 0, east: 4.25 },
  errorZ: zero,
  errorY: zero,
}

function savedRecord(patch: Partial<FtRecord> = {}): FtRecord {
  const approved = approveFormTraveller({
    state: defaultFormTraveller(),
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    nextLabel: "P2-M01",
    existingNodeId: "m00",
    surveyRecordId: "survey-1",
    stageName: "CS101_PierTable_Complete",
    surveyStageId: "3",
    surveyStageName: "CS3011_Seg01_FT-S Setting",
    surveyedOn: "2026-11-18",
    settingOutZ: settingZ,
    settingOutY: settingY,
    siteZ: { west: 1, center: 5, east: 2 },
    siteY: { west: -3, center: 0, east: 3 },
    wetConcreteZ: { west: 4, center: 16, east: 7 },
    approvedAt: "2026-11-19T01:00:00.000Z",
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) throw new Error("fixture")
  return { ...approved.record, ...patch }
}

function approve(record: FtRecord, state: CastingApprovalState = defaultCastingApprovals(), confirmMissingSurvey = false) {
  return approveCastingRecord({
    state,
    record,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2",
    nextLabel: "P2-M01",
    actor: { userId: null },
    approvedAt: "2026-11-19T02:00:00.000Z",
    confirmMissingSurvey,
  })
}

function stored(record: FtRecord): FtState {
  return {
    group: 0,
    byGroup: {
      [record.bcmKey]: {
        selectedNextId: record.nextNodeId,
        nodes: { [record.nextNodeId]: { draft: null, approved: record } },
      },
    },
  }
}

test("casting approval locks the saved snapshot and rejects a second active approval", () => {
  assert.equal(authorizeCastingApproval({ userId: null }).ok, true)
  assert.equal(authorizeCastingCancellation({ userId: null }).ok, true)
  const record = savedRecord()
  const before = JSON.stringify(record)
  assert.equal(castingApprovalGate({ record: null, unsaved: false, saving: false, records: [] }).ok, false)
  assert.equal(castingApprovalGate({ record, unsaved: true, saving: false, records: [] }).ok, false)
  assert.equal(castingApprovalGate({ record, unsaved: false, saving: true, records: [] }).ok, false)
  const blank = savedRecord({ siteZ: { west: 1, center: null, east: 2 }, targetZ: { west: 1, center: null, east: 1 } })
  const blockedBlank = approve(blank)
  assert.equal(blockedBlank.ok, false)
  const first = approve(record)
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(JSON.stringify(record), before)
  assert.equal(first.approval.revision, 0)
  assert.equal(first.approval.status, "approved")
  assert.equal(first.approval.approvedBy, UNASSIGNED_ACTOR)
  assert.equal(first.approval.targetZ.center, record.targetZ.center)
  assert.equal(first.approval.targetZ.center, 25.248)
  assert.equal(first.approval.history.targetZ.center, 25.68)
  assert.equal(first.approval.sourceRecordId, record.id)
  const records = castingApprovalsFor(first.state, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.equal(castingApprovalGate({ record, unsaved: false, saving: false, records }).ok, false)
  const duplicate = approve(record, first.state)
  assert.equal(duplicate.ok, false)
  const otherNode = savedRecord({ id: "other-node", nextNodeId: "m02" })
  const other = approve(otherNode, first.state)
  assert.equal(other.ok, true)
  const replaced = { ...record, siteZ: { west: 1, center: 9, east: 2 }, targetZ: { ...record.targetZ, center: 25.252 } }
  assert.match(formTravellerChangeBlocked(first.state, "VIA06", "P684_P687", stored(record), stored(replaced)), /approved for casting/)
  assert.equal(formTravellerChangeBlocked(first.state, "VIA06", "P684_P687", stored(record), stored(record)), "")
  assert.equal(formTravellerChangeBlocked(first.state, "OTHER", "P684_P687", stored(record), stored(replaced)), "")
  const withAnotherBcm = stored(record)
  withAnotherBcm.byGroup["P684-1::P686"] = { selectedNextId: "s02", nodes: {} }
  assert.equal(formTravellerChangeBlocked(first.state, "VIA06", "P684_P687", stored(record), withAnotherBcm), "")
})

test("cancellation keeps the revision and the next apply creates the next revision", () => {
  const record = savedRecord()
  const first = approve(record)
  assert.equal(first.ok, true)
  if (!first.ok) return
  const missingReason = cancelCastingApproval({
    state: first.state,
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    reason: "  ",
    actor: { userId: null },
  })
  assert.equal(missingReason.ok, false)
  const cancelled = cancelCastingApproval({
    state: first.state,
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    reason: "Survey was revised",
    actor: { userId: null },
    cancelledAt: "2026-11-19T03:00:00.000Z",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  assert.equal(cancelled.approval.revision, 0)
  assert.equal(cancelled.approval.status, "cancelled")
  assert.equal(cancelled.approval.targetZ.center, 25.248)
  assert.equal(cancelled.approval.approvedAt, first.approval.approvedAt)
  assert.equal(cancelled.approval.cancellationReason, "Survey was revised")
  assert.equal(cancelled.approval.cancelledBy, UNASSIGNED_ACTOR)
  const historyRecords = castingApprovalsFor(cancelled.state, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.equal(historyRecords.length, 1)
  assert.equal(officialCastingPdf(historyRecords)?.status, "cancelled")
  const sameSave = approve(record, cancelled.state)
  assert.equal(sameSave.ok, false)
  const revised = savedRecord({ id: `${record.id}#2`, approvedAt: "2026-11-19T04:00:00.000Z", siteZ: { west: 1, center: 8, east: 2 } })
  revised.targetZ = { ...revised.targetZ, center: 25.251 }
  const second = approveCastingRecord({
    state: cancelled.state,
    record: revised,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2",
    nextLabel: "P2-M01",
    actor: { userId: null },
    approvedAt: "2026-11-19T05:00:00.000Z",
  })
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.approval.revision, 1)
  assert.equal(second.approval.targetZ.center, 25.251)
  const both = castingApprovalsFor(second.state, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.deepEqual(both.map((item) => [item.revision, item.status]), [[0, "cancelled"], [1, "approved"]])
  assert.equal(officialCastingPdf(both)?.revision, 1)
  assert.match(formTravellerChangeBlocked(second.state, "VIA06", "P684_P687", stored(revised), stored(record)), /approved for casting/)
})

test("a segment without a survey needs explicit confirmation and stays isolated", () => {
  const record = savedRecord({ surveyRecordId: "", stageName: "", surveyedOn: "" })
  const refused = approve(record)
  assert.equal(refused.ok, false)
  const accepted = approve(record, defaultCastingApprovals(), true)
  assert.equal(accepted.ok, true)
  if (!accepted.ok) return
  assert.equal(accepted.approval.surveyRecordId, "")
  const otherProject = castingApprovalsFor(accepted.state, "OTHER", "P684_P687", "P684::P687", "m01")
  assert.equal(otherProject.length, 0)
  const otherPackage = castingApprovalsFor(accepted.state, "VIA06", "Other", "P684::P687", "m01")
  assert.equal(otherPackage.length, 0)
})

test("approval history reloads with the project and a geometry apply leaves it in place", () => {
  const record = savedRecord()
  const first = approve(record)
  assert.equal(first.ok, true)
  if (!first.ok) return
  const base = freshState()
  base.info = { ...base.info, projectName: "FT Isolation", packageName: "P684_P687" }
  base.projectId = "VIA06"
  base.formTraveller = stored(record)
  base.castingApproval = first.state
  const applied = applyProject(base)
  assert.equal(applied.ok, true)
  if (!applied.ok) return
  assert.equal(applied.state.formTraveller?.byGroup["P684::P687"].nodes.m01.approved?.targetZ.center, 25.248)
  assert.equal(applied.state.castingApproval?.byScope[Object.keys(first.state.byScope)[0]][0].revision, 0)
  const loaded = applySaved(JSON.parse(JSON.stringify(approvedPayload(applied.state))), freshState())
  const restored = castingApprovalsFor(loaded?.castingApproval, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.equal(restored[0]?.status, "approved")
  assert.equal(restored[0]?.targetZ.center, 25.248)
  assert.equal(restored[0]?.targetY.west, -4.25)
  assert.equal(restored[0]?.siteY.west, -3)
  const legacy = applySaved({ projectId: "prj", horizontal: freshState().horizontal, vertical: freshState().vertical }, freshState())
  assert.deepEqual(legacy?.castingApproval, defaultCastingApprovals())
  assert.deepEqual(normalizeCastingApprovals(undefined), defaultCastingApprovals())
})

test("the casting PDF prints the frozen form setting coordinate sheet", () => {
  const record = savedRecord()
  const sheet = {
    pier: formSettingPierHeading("P2-S00"),
    segment: "P2-S00",
    x: formSettingX(55),
    y: record.targetY,
    z: record.targetZ,
  }
  const first = approveCastingRecord({
    state: defaultCastingApprovals(),
    record,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2",
    nextLabel: "P2-S00",
    formSetting: sheet,
    actor: { userId: null },
    approvedAt: "2026-11-20T02:00:00.000Z",
  })
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(formSettingPierHeading("P2-S00"), "Pier P2")
  assert.deepEqual(first.approval.formSetting?.x, { west: 55, center: 55, east: 55 })
  assert.equal(first.approval.formSetting?.z.center, record.targetZ.center)
  assert.equal(formSettingPdfFilename("P2-S00", 0), "Form_Setting_Coordinate_P2-S00_Rev00.pdf")
  assert.equal(
    ftCastingPdfFilename({ project: "VIA06", packageName: "P684_P687", bcmLabel: "P684 to P687", segment: "P2-M02", revision: 1 }),
    "FT_Setting_VIA06_P684_P687_P684-to-P687_P2-M02_Rev01.pdf",
  )
  const approvedPdf = Buffer.from(ftCastingPdf({ approval: first.approval })).toString("latin1")
  assert.match(approvedPdf, /FORM SETTING COORDINATE/)
  assert.match(approvedPdf, /APPROVED FOR CASTING/)
  assert.match(approvedPdf, /Pier P2/)
  assert.match(approvedPdf, /P2-S00/)
  assert.match(approvedPdf, /2026-11-20/)
  assert.match(approvedPdf, /55\.0000/)
  assert.match(approvedPdf, /25\.2480/)
  assert.match(approvedPdf, /-4\.2500/)
  assert.match(approvedPdf, /NEW CAST - P2-S00/)
  assert.match(approvedPdf, /West/)
  assert.match(approvedPdf, /Center/)
  assert.match(approvedPdf, /East/)
  assert.match(approvedPdf, /F\/T SETTING ADJUSTMENTS/)
  assert.match(approvedPdf, /Station/)
  assert.match(approvedPdf, /Setting Out Z/)
  assert.match(approvedPdf, /Site Adjustment Z/)
  assert.match(approvedPdf, /25\.2270/)
  assert.match(approvedPdf, /16\.000/)
  assert.doesNotMatch(approvedPdf, /Lateral Y/)
  assert.match(approvedPdf, /SETTING-OUT VALUES/)
  assert.match(approvedPdf, /ENVICO/)
  assert.match(approvedPdf, /SURVEY/)
  assert.match(approvedPdf, /CHECK/)
  assert.equal((approvedPdf.match(/\/Type \/Page[^s]/g) || []).length, 1)
  assert.doesNotMatch(approvedPdf, /Approval revision/)
  assert.doesNotMatch(approvedPdf, /LOCAL COORDINATES/)
  assert.doesNotMatch(approvedPdf, /A'/)
  assert.doesNotMatch(approvedPdf, /NOT VALID FOR CASTING/)
  const legacy = formSettingForExport(null, {
    pier: formSettingPierHeading(first.approval.nextLabel),
    segment: first.approval.nextLabel,
    x: formSettingX(55),
    y: first.approval.targetY,
    z: first.approval.targetZ,
  })
  assert.equal(legacy.pier, "Pier P2")
  assert.equal(legacy.x.west, 55)
  assert.equal(formSettingForExport(first.approval.formSetting, { ...legacy, x: formSettingX(1), pier: "Pier P9" }).x.west, 55)
  const legacyPdf = Buffer.from(ftCastingPdf({ approval: { ...first.approval, formSetting: null } })).toString("latin1")
  assert.match(legacyPdf, /Pier P2/)
  assert.doesNotMatch(legacyPdf, /55\.0000/)
  assert.doesNotMatch(legacyPdf, /Approval revision/)
  const reloaded = normalizeCastingApprovals(JSON.parse(JSON.stringify(first.state)))
  const kept = castingApprovalsFor(reloaded, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.equal(kept[0]?.formSetting?.x.west, 55)
  const cancelled = cancelCastingApproval({
    state: first.state,
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    reason: "Hold the pour",
    actor: { userId: null },
    cancelledAt: "2026-11-19T03:00:00.000Z",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  assert.equal(cancelled.approval.formSetting?.z.center, record.targetZ.center)
  assert.equal(castingApprovalsFor(cancelled.state, "VIA06", "P684_P687", "P684::P687", "m01")[0]?.status, "cancelled")
  const revised = savedRecord({ id: `${record.id}#2`, targetZ: { ...record.targetZ, center: 25.251 } })
  const second = approveCastingRecord({
    state: cancelled.state,
    record: revised,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2",
    nextLabel: "P2-S00",
    formSetting: { ...sheet, z: revised.targetZ },
    actor: { userId: null },
    approvedAt: "2026-11-19T05:00:00.000Z",
  })
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.approval.revision, 1)
  assert.equal(second.approval.formSetting?.z.center, 25.251)
  const both = castingApprovalsFor(second.state, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.deepEqual(both.map((item) => [item.revision, item.status, item.formSetting?.z.center]), [[0, "cancelled", record.targetZ.center], [1, "approved", 25.251]])
  const cancelledPdf = Buffer.from(ftCastingPdf({ approval: cancelled.approval })).toString("latin1")
  assert.match(cancelledPdf, /CANCELLED - NOT VALID FOR CASTING/)
  assert.match(cancelledPdf, /55\.0000/)
  assert.match(cancelledPdf, /Site Adjustment Z/)
})

test("form setting adjustment PDF rows use item, unit, and center only", () => {
  const record = savedRecord()
  const rows = formSettingAdjustmentPdfTableBody({
    stationLocalXCenter: 160,
    settingOutZ: record.settingOutZ,
    siteZ: record.siteZ,
    wetConcreteZ: record.wetConcreteZ,
  })
  assert.deepEqual(
    rows.map((row) => row[0]),
    ["Station (X)", "Setting Out Z", "Site Adjustment Z", "F/T Deflection by WC"],
  )
  assert.deepEqual(
    rows.map((row) => row[1]),
    ["m", "m", "mm", "mm"],
  )
  assert.equal(rows[0][2], "160.0000")
  assert.equal(rows[1][2], "25.2270")
  assert.equal(rows[2][2], "5.000")
  assert.equal(rows[3][2], "16.000")
  const approved = approve(record)
  assert.equal(approved.ok, true)
  if (!approved.ok) return
  const pdf = Buffer.from(ftCastingPdf({ approval: approved.approval, settingOutLocalXCenter: 160 })).toString("latin1")
  assert.match(pdf, /160\.0000/)
  assert.doesNotMatch(pdf, /Vertical Z/)
})

test("the approved survey stage is stored by id and survives cancellation", () => {
  const open = approve(savedRecord({ surveyStageId: "", surveyStageName: "" }))
  assert.equal(open.ok, true)
  if (!open.ok) return
  assert.equal(open.approval.surveyStageId, "")
  assert.equal(open.approval.surveyStageName, "")
  const record = savedRecord()
  const first = approve(record)
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.approval.surveyStageId, "3")
  assert.equal(first.approval.surveyStageName, "CS3011_Seg01_FT-S Setting")
  const stages = [
    { id: "2", name: "CS101_PierTable_Complete" },
    { id: "3", name: "CS3011_Seg01_FT-S Setting" },
  ]
  assert.deepEqual(approvedSurveyStage(first.approval, stages), {
    approvalId: first.approval.id,
    stageId: "3",
    stageName: "CS3011_Seg01_FT-S Setting",
  })
  assert.equal(approvedSurveyStage(first.approval, [{ id: "3", name: "Renamed" }]), null)
  assert.equal(approvedSurveyStage(first.approval, [{ id: "0", name: "CS3011_Seg01_FT-S Setting" }]), null)
  const cancelled = cancelCastingApproval({
    state: first.state,
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    reason: "Revise the survey stage",
    actor: { userId: null },
    cancelledAt: "2026-11-19T03:00:00.000Z",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  assert.equal(cancelled.approval.status, "cancelled")
  assert.equal(cancelled.approval.surveyStageId, "3")
  assert.equal(approvedSurveyStage(cancelled.approval, stages), null)
  const revised = savedRecord({ id: `${record.id}#2`, surveyStageId: "4", surveyStageName: "CS3018_Seg01_PS" })
  const second = approveCastingRecord({
    state: cancelled.state,
    record: revised,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2",
    nextLabel: "P2-M01",
    actor: { userId: null },
    approvedAt: "2026-11-19T05:00:00.000Z",
  })
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.approval.revision, 1)
  assert.equal(second.approval.surveyStageId, "4")
  const both = castingApprovalsFor(second.state, "VIA06", "P684_P687", "P684::P687", "m01")
  assert.deepEqual(both.map((item) => [item.status, item.surveyStageId]), [["cancelled", "3"], ["approved", "4"]])
  const legacy = normalizeCastingApprovals(JSON.parse(JSON.stringify(first.state).replace('"surveyStageId":"3"', '"surveyStageId":null').replace('"surveyStageName":"CS3011_Seg01_FT-S Setting"', '"surveyStageName":null')))
  assert.equal(castingApprovalsFor(legacy, "VIA06", "P684_P687", "P684::P687", "m01")[0]?.surveyStageId, "")
})

test("a self-referenced node approves without a previous survey and a dependent node still requires one", () => {
  const record = savedRecord({
    id: "P684::P687::p2::2026-11-19T01:00:00.000Z",
    nextNodeId: "p2",
    existingNodeId: "",
    surveyRecordId: "",
    stageName: "",
    surveyedOn: "",
  })
  const gate = castingApprovalGate({ record, unsaved: false, saving: false, records: [], selfReferenced: true })
  assert.equal(gate.ok, true)
  if (!gate.ok) return
  assert.equal(gate.missingSurvey, false)
  const accepted = approveCastingRecord({
    state: defaultCastingApprovals(),
    record,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2-M00",
    nextLabel: "P2",
    actor: { userId: null },
    approvedAt: "2026-11-19T02:00:00.000Z",
    selfReferenced: true,
  })
  assert.equal(accepted.ok, true)
  if (!accepted.ok) return
  assert.equal(accepted.approval.existingNodeId, "")
  assert.equal(accepted.approval.existingLabel, "")
  assert.equal(accepted.approval.surveyRecordId, "")
  assert.equal(accepted.approval.surveyedOn, "")
  assert.equal(accepted.approval.history.targetZ.center, null)
  assert.equal(accepted.approval.history.errorY.center, null)
  assert.equal(accepted.approval.targetZ.center, record.targetZ.center)
  assert.equal(accepted.approval.surveyStageId, "3")
  const stale = savedRecord({ existingNodeId: "m00", surveyRecordId: "survey-1" })
  const blocked = castingApprovalGate({ record: stale, unsaved: false, saving: false, records: [], selfReferenced: true })
  assert.equal(blocked.ok, false)
  const dependent = castingApprovalGate({
    record: savedRecord({ surveyRecordId: "" }),
    unsaved: false,
    saving: false,
    records: [],
  })
  assert.equal(dependent.ok, true)
  if (!dependent.ok) return
  assert.equal(dependent.missingSurvey, true)
})

test("approved form setting A/B/C coordinates match the exported PDF global table", () => {
  const record = savedRecord()
  const globalX: FtTriple = { west: 505502.968, center: 505506.709, east: 505510.455 }
  const globalY: FtTriple = ftDisplayTargetGlobalY({ west: 1588939.898, center: 1588941.9, east: 1588943.902 })
  const table = formSettingSheetTargetTable({ globalX: ftDisplayTargetGlobalX(globalX), globalY, targetZ: record.targetZ })
  const sheet = {
    pier: formSettingPierHeading("P3"),
    segment: "P3",
    ...table,
  }
  const approved = approveCastingRecord({
    state: defaultCastingApprovals(),
    record,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "P2",
    nextLabel: "P3",
    formSetting: sheet,
    actor: { userId: null },
    approvedAt: "2026-12-03T02:00:00.000Z",
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) return
  const onScreen = formSettingSheetDisplayValues(approved.approval.formSetting || sheet)
  const pdf = formSettingSheetPdf({
    approval: approved.approval,
    segmentLabel: "P3",
    stationX: 160,
    selfReferenced: false,
  })
  assert.ok(pdf)
  if (!pdf) return
  const text = Buffer.from(pdf.bytes).toString("latin1")
  for (const row of onScreen) {
    assert.match(text, new RegExp(row.x.replace(".", "\\.")))
    assert.match(text, new RegExp(row.y.replace(".", "\\.")))
    assert.match(text, new RegExp(row.z.replace(".", "\\.")))
  }
  assert.doesNotMatch(text, /160\.0000/)
})

test("the form setting sheet export uses the approved snapshot and refuses a cancelled approval", () => {
  const record = savedRecord()
  const sheet = {
    pier: "Pier P3",
    segment: "P3-S00",
    x: formSettingX(160),
    y: record.targetY,
    z: record.targetZ,
  }
  const approved = approveCastingRecord({
    state: defaultCastingApprovals(),
    record,
    history,
    bcmLabel: "P684 to P687",
    existingLabel: "KEEP-JOINT",
    nextLabel: "P3-S00",
    formSetting: sheet,
    actor: { userId: null },
    approvedAt: "2026-11-20T02:00:00.000Z",
  })
  assert.equal(approved.ok, true)
  if (!approved.ok) return
  const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  const fromSnapshot = formSettingSheetPdf({
    approval: approved.approval,
    segmentLabel: "P9-S99",
    stationX: 999.25,
    selfReferenced: false,
    imageDataUrl,
  })
  const fromCastingControl = formSettingSheetPdf({
    approval: approved.approval,
    segmentLabel: approved.approval.nextLabel,
    stationX: 160,
    selfReferenced: false,
    imageDataUrl,
  })
  assert.ok(fromSnapshot)
  assert.ok(fromCastingControl)
  if (!fromSnapshot || !fromCastingControl) return
  const surveyPdf = Buffer.from(fromSnapshot.bytes).toString("latin1")
  const castingPdf = Buffer.from(fromCastingControl.bytes).toString("latin1")
  const pageBody = (pdf: string) => pdf.slice(pdf.indexOf("stream\n"), pdf.indexOf("endstream"))
  assert.equal(pageBody(surveyPdf), pageBody(castingPdf))
  assert.match(surveyPdf, /FORM SETTING COORDINATE/)
  assert.match(surveyPdf, /APPROVED FOR CASTING/)
  assert.match(surveyPdf, /Pier P3/)
  assert.match(surveyPdf, /P3-S00/)
  assert.match(surveyPdf, /160\.0000/)
  assert.match(surveyPdf, /25\.2480/)
  assert.doesNotMatch(surveyPdf, /999\.2500/)
  assert.doesNotMatch(surveyPdf, /P9-S99/)
  assert.match(surveyPdf, /KEEP-JOINT/)
  const initial = formSettingSheetPdf({
    approval: approved.approval,
    segmentLabel: "P3-S00",
    stationX: 160,
    selfReferenced: true,
    imageDataUrl,
  })
  assert.ok(initial)
  assert.doesNotMatch(Buffer.from(initial?.bytes || []).toString("latin1"), /KEEP-JOINT/)
  const cancelled = cancelCastingApproval({
    state: approved.state,
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: record.nextNodeId,
    reason: "Hold the pour",
    actor: { userId: null },
    cancelledAt: "2026-11-21T03:00:00.000Z",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  assert.equal(formSettingSheetPdf({
    approval: cancelled.approval,
    segmentLabel: "P3-S00",
    stationX: 160,
  }), null)
  assert.equal(formSettingSheetPdf({ approval: null, segmentLabel: "P3-S00", stationX: 160 }), null)
  assert.equal(NO_APPROVED_FORM_SETTING_SHEET, "No valid approved Form Setting Sheet is available for this segment.")
})

test("cancelling casting approval is the approval that drops out of the active list", () => {
  const first = approve(savedRecord())
  assert.equal(first.ok, true)
  if (!first.ok) return
  const cancelled = cancelCastingApproval({
    state: first.state,
    projectId: "VIA06",
    packageName: "P684_P687",
    bcmKey: "P684::P687",
    nextNodeId: "m01",
    reason: "Revise the setting",
    actor: { userId: null },
    cancelledAt: "2026-11-19T04:00:00.000Z",
  })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  const lost = lostActiveCastingApprovals(first.state, cancelled.state)
  assert.equal(lost.length, 1)
  assert.equal(lost[0]?.nextNodeId, "m01")
  assert.equal(lost[0]?.bcmKey, "P684::P687")
  assert.equal(lostActiveCastingApprovals(cancelled.state, cancelled.state).length, 0)
})
