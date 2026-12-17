"use client"

import { useState } from "react"
import { createPortal } from "react-dom"
import { activeCastingApproval, castingApprovalsFor } from "@/lib/casting-approval"
import { deflectionGroupForState, methodBDeflectionReference, parseClipboardGrid } from "@/lib/construction-deflection"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { buildControlLineTable, surveyStageForNode } from "@/lib/control-line"
import { readReferences } from "@/lib/geometry/casting-reference"
import { fmt, picture, readNumber, type AppState } from "@/lib/model"
import { buildErectionSheet, targetElevationM } from "@/lib/erection-sheet"
import { formatCastingApprovalDateDisplay, formSettingPierHeading, formSettingPierName } from "@/lib/form-setting-sheet"
import { useAuth } from "@/components/auth/AuthProvider"
import { guardExport } from "@/lib/auth/export-guard"
import { BoxGirderSurveyDiagram } from "@/components/geometry/BoxGirderSurveyDiagram"
import { SavedProjectFields, type ProjectSelection } from "./SavedProjectFields"
import { isSelfReferencedNode } from "@/lib/form-traveller"
import { NO_APPROVED_FORM_SETTING_SHEET } from "@/lib/ft-casting-messages"
import { adjustedElevation, approvedAdjustmentMm, buildSettingOutTable } from "@/lib/setting-out"
import {
  chosenErectionRecords,
  displayedSurvey,
  emptySurveyDraft,
  erectionRecords,
  normalizeSurveys,
  NOT_CAST_MESSAGE,
  SURVEY_LOCKED_MESSAGE,
  pasteSurveyCoordinates,
  segmentSurveyDate,
  segmentSurveyStatus,
  cancelNodeSurvey,
  submitNodeSurvey,
  surveySubmissionDay,
  surveyTargetGlobalReady,
  surveyTargetGlobalXY,
  targetStageControlLineMm,
  withSurveyGroup,
  writeSurveyDraft,
  type SurveyDraft,
  type SurveyField,
  type SurveySide,
  type SurveyState,
} from "@/lib/survey-submission"

const POINTS: { side: SurveySide; cp: string; name: string }[] = [
  { side: "west", cp: "A", name: "West" },
  { side: "center", cp: "B", name: "Center" },
  { side: "east", cp: "C", name: "East" },
]

const CONFIRMATION = [
  { key: "checkedBy", label: "Checked by" },
  { key: "approvedBy", label: "Approved by" },
  { key: "reviewedBy", label: "Reviewed by" },
] as const

function PanelIcon({ name }: { name: "target" | "tripod" }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === "target" ? (
        <>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2.2" />
          <path d="M12 3.2v2.4M12 18.4v2.4M3.2 12h2.4M18.4 12h2.4" />
        </>
      ) : (
        <>
          <circle cx="12" cy="4.2" r="1.6" />
          <path d="M12 5.7v4.2M7.6 9.9h8.8" />
          <path d="M12 9.9L5.8 20M12 9.9L18.2 20M12 9.9V20" />
        </>
      )}
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4v10" />
      <path d="M8 10l4 4 4-4" />
      <path d="M5 19h14" />
    </svg>
  )
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12l16-7-6 16-2.5-6.5L4 12z" />
    </svg>
  )
}

export function SurveySubmissionPanel({
  state,
  approved,
  labels,
  selection,
  onState,
  onSubmit,
}: {
  state: AppState
  approved: AppState
  labels: string[]
  selection: ProjectSelection
  onState: (next: AppState) => void
  onSubmit: (surveys: SurveyState) => Promise<{ ok: boolean; message: string }>
}) {
  const { user, canEditSurvey, canSubmitSurvey, canCancelSurvey, canExport, showSurveyExports } = useAuth()
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null)
  const [pasteAt, setPasteAt] = useState<{ side: SurveySide; field: SurveyField }>({ side: "west", field: "x" })
  const [phase, setPhase] = useState<"idle" | "submitting" | "done" | "error">("idle")
  const [message, setMessage] = useState("")
  const [exporting, setExporting] = useState<"history" | "sheet" | null>(null)
  const [cancelDialog, setCancelDialog] = useState(false)
  const [cancelPhase, setCancelPhase] = useState<"idle" | "cancelling">("idle")
  const [cancelError, setCancelError] = useState("")
  const [formNodeId, setFormNodeId] = useState<string | null>(null)
  const maxGroup = Math.max(0, labels.length - 1)
  const groupIndex = Math.min(selection.bcmIndex ?? 0, maxGroup)
  const packed = controlLayoutForGroup(approved, groupIndex)
  const reference = methodBDeflectionReference(approved, groupIndex)
  const approvedView = picture({ ...approved, segment: { ...approved.segment, group: groupIndex } })
  const refs = readReferences(approvedView.group.references)
  const deflection = deflectionGroupForState(
    { ...approved, constructionDeflection: { ...approved.constructionDeflection, group: groupIndex } },
    reference.labels,
    reference.ids,
    reference.legacyFinalLabel,
  )
  const control = buildControlLineTable({
    labels: reference.labels,
    ids: reference.ids,
    localX: reference.localX,
    elevations: reference.elevations,
    nodeNumbers: deflection.nodes.map((node) => node.nodeNumber),
    stages: deflection.stages.map((stage) => ({ name: stage.name, deflections: stage.deflections })),
    draftGroup: approved.controlLine?.byGroup?.[packed.key],
    approvedGroup: approved.controlLine?.byGroup?.[packed.key],
  })
  const adjustmentMm = approvedAdjustmentMm(approved.settingOut, packed.key)
  const settingOut = buildSettingOutTable({
    labels: packed.layout.nodes.map((node) => node.label),
    joints: packed.layout.joints,
    ids: packed.ids,
    references: refs,
    geom: packed.geom,
    adjustmentMm,
    methodLocalX: reference.localX,
  })
  const ids = packed.ids
  const nodeLabels = packed.layout.nodes.map((node) => node.label)
  const projectName = approved.info.projectName || ""
  const packageName = approved.info.packageName || ""
  const stored = normalizeSurveys(state.surveys).byGroup[packed.key]
  const statusOf = (nodeId: string, bcmKey = packed.key, nodeRecord = stored?.nodes[nodeId]) => {
    const approval = activeCastingApproval(castingApprovalsFor(approved.castingApproval, approved.projectId, packageName, bcmKey, nodeId))
    return segmentSurveyStatus(nodeRecord, Boolean(approval))
  }
  const requestedId = ids.includes(stored?.selectedId || "") ? stored?.selectedId || "" : ""
  const requestedLocked = Boolean(requestedId) && statusOf(requestedId) === "Not Cast"
  const activeId = requestedId && !requestedLocked ? requestedId : ""
  const activeIndex = ids.indexOf(activeId)
  const record = stored?.nodes[activeId]
  const submitted = Boolean(record?.approved)
  const draft = activeId ? displayedSurvey(record) : emptySurveyDraft()
  const stages = control.stages.map((stage, index) => ({
    id: String(index),
    name: String(stage.name || "").trim(),
    controlLineMm: activeIndex >= 0 ? stage.controlLines[activeIndex] ?? null : null,
  }))
  const casting = activeCastingApproval(castingApprovalsFor(state.castingApproval, approved.projectId, approved.info.packageName || "", packed.key, activeId))
  const historical = record?.approved || null
  const settingNode = settingOut.nodes.find((node) => node.id === activeId)
  const baseElevation = activeIndex >= 0 ? adjustedElevation(packed.layout.joints[activeIndex]?.z, adjustmentMm) : null
  const globalTargets = surveyTargetGlobalXY(settingNode)
  const globalTargetsReady = surveyTargetGlobalReady(settingNode)
  const stageLabel = surveyStageForNode(state.controlLine?.byGroup?.[packed.key], activeId)
  const controlStage = stageLabel ? stages.find((item) => item.name === stageLabel) || null : null
  const targetStageLine = targetStageControlLineMm(stages, stageLabel)
  const previewTargetZ = targetStageLine != null ? targetElevationM(baseElevation, targetStageLine) : null
  const shownTargetZ = stageLabel
    ? { west: previewTargetZ, center: previewTargetZ, east: previewTargetZ }
    : { west: null, center: null, east: null }
  const shownTargetXY = globalTargetsReady ? globalTargets : { west: { x: null, y: null }, center: { x: null, y: null }, east: { x: null, y: null } }
  const segmentLabel = nodeLabels[activeIndex] || activeId
  const castingApprovalActive = activeCastingApproval(
    castingApprovalsFor(approved.castingApproval, approved.projectId, packageName, packed.key, activeId),
  )
  const castingApprovalDate = castingApprovalActive
    ? formatCastingApprovalDateDisplay(castingApprovalActive.approvedAt) || "Not Approved"
    : "Not Approved"
  const pier = formSettingPierName(segmentLabel) || formSettingPierHeading(segmentLabel)
  const saveDraft = (next: SurveyDraft) => {
    if (!activeId || submitted) return
    setPhase("idle")
    setMessage("")
    onState({ ...state, surveys: writeSurveyDraft(state.surveys, packed.key, activeId, next) })
  }
  const showNumber = (side: SurveySide, field: SurveyField, value: number | null) => {
    const key = `${activeId}:${side}:${field}`
    if (edit?.key === key) return edit.text
    return fmt(value, 4)
  }
  const onPaste = (event: { clipboardData: DataTransfer; preventDefault: () => void }) => {
    const text = event.clipboardData.getData("text/plain")
    const grid = parseClipboardGrid(text)
    const wide = grid.length > 1 || (grid[0]?.length || 0) > 1
    if (!wide || !activeId || submitted) return
    event.preventDefault()
    setEdit(null)
    saveDraft(pasteSurveyCoordinates(draft, pasteAt.side, pasteAt.field, grid))
  }
  const submit = async () => {
    if (submitted) {
      setPhase("error")
      setMessage(SURVEY_LOCKED_MESSAGE)
      return
    }
    if (!activeId || statusOf(activeId) === "Not Cast") {
      setPhase("error")
      setMessage(activeId ? NOT_CAST_MESSAGE : "Select a segment node.")
      return
    }
    if (!stageLabel || !controlStage) {
      setPhase("error")
      setMessage("Select the Survey Stage for this segment on Control Line.")
      return
    }
    if (targetStageLine == null) {
      setPhase("error")
      setMessage(`No approved control line is available for this node at ${stageLabel}.`)
      return
    }
    setPhase("submitting")
    setMessage("")
    const result = submitNodeSurvey({
      surveys: writeSurveyDraft(state.surveys, packed.key, activeId, { ...draft, stageId: controlStage.id }),
      bcmKey: packed.key,
      nodeId: activeId,
      nodeLabel: segmentLabel,
      stageName: stageLabel,
      castingApprovalId: casting?.id || "",
      controlLineMm: targetStageLine,
      baseElevation,
      projectId: approved.projectId,
      packageName,
      settingOutZ: {
        center: baseElevation,
        east: baseElevation,
        west: baseElevation,
      },
      settingOutY: {
        center: settingNode?.localReady ? settingNode.local?.center.y ?? null : null,
        east: settingNode?.localReady ? settingNode.local?.east.y ?? null : null,
        west: settingNode?.localReady ? settingNode.local?.west.y ?? null : null,
      },
      targetGlobalX: {
        west: globalTargets.west.x,
        center: globalTargets.center.x,
        east: globalTargets.east.x,
      },
      targetGlobalY: {
        west: globalTargets.west.y,
        center: globalTargets.center.y,
        east: globalTargets.east.y,
      },
      role: user?.role ?? null,
    })
    if (!result.ok) {
      setPhase("error")
      setMessage(result.message)
      return
    }
    const saved = await onSubmit(result.surveys)
    if (!saved.ok) {
      setPhase("error")
      setMessage(saved.message)
      return
    }
    setEdit(null)
    setPhase("done")
    setMessage("")
  }
  const closeCancelDialog = () => {
    setCancelDialog(false)
    setCancelPhase("idle")
    setCancelError("")
  }

  const openCancelDialog = () => {
    setCancelError("")
    setCancelDialog(true)
  }

  const confirmCancelSurvey = async () => {
    if (cancelPhase === "cancelling") return
    if (!canCancelSurvey) {
      setCancelError("Your role cannot cancel submitted surveys.")
      return
    }
    if (!activeId) {
      setCancelError("Select a segment node.")
      return
    }
    if (!submitted) {
      closeCancelDialog()
      return
    }
    setCancelPhase("cancelling")
    setCancelError("")
    setMessage("")
    try {
      const result = cancelNodeSurvey({
        surveys: state.surveys,
        bcmKey: packed.key,
        nodeId: activeId,
        nodeLabel: segmentLabel,
        projectId: approved.projectId,
        packageName,
        role: user?.role ?? null,
      })
      if (!result.ok) {
        setCancelError(result.message)
        setPhase("error")
        setMessage(result.message)
        return
      }
      const saved = await onSubmit(result.surveys)
      if (!saved.ok) {
        const text = saved.message || "The survey cancellation could not be saved."
        setCancelError(text)
        setPhase("error")
        setMessage(text)
        return
      }
      setEdit(null)
      setPhase("idle")
      setMessage(result.message)
      closeCancelDialog()
    } catch {
      const text = "The survey cancellation could not be completed."
      setCancelError(text)
      setPhase("error")
      setMessage(text)
    } finally {
      setCancelPhase("idle")
    }
  }
  const sheetNodeId = formNodeId && ids.includes(formNodeId) ? formNodeId : requestedId
  const selectedIndex = ids.indexOf(sheetNodeId)
  const selectedLabel = nodeLabels[selectedIndex] || ""
  const selectedStation = packed.layout.localX[selectedIndex]
  const formApproval = activeCastingApproval(castingApprovalsFor(approved.castingApproval, approved.projectId, packageName, packed.key, sheetNodeId))
  const downloadHistory = () => {
    if (exporting || !canExport("survey-fabrication-status")) return
    setExporting("history")
    void guardExport("survey-fabrication-status", async () => {
      const today = new Date()
      const generatedOn = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
      const records = erectionRecords(approved.surveys, packed.key)
      const sheet = buildErectionSheet({
        ids,
        labels: nodeLabels,
        stationX: packed.layout.localX,
        settingOut,
        surveys: chosenErectionRecords(records),
      })
      const historyReport = await import("@/lib/erection-history-report")
      const bytes = historyReport.erectionHistoryPdf({
        projectName,
        packageName,
        bcmLabel: labels[groupIndex] || "",
        generatedOn,
        sheet,
        statuses: sheet.nodes.map((node) => statusOf(node.id)),
        referenceIds: ids.filter((id) => isSelfReferencedNode(refs, id)),
        piers: packed.layout.piers,
        direction: packed.layout.direction,
        bcmLength: packed.layout.bcmLength,
      })
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
      const link = document.createElement("a")
      link.href = url
      link.download = historyReport.erectionHistoryPdfFilename(projectName, packageName)
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
      .catch((error: Error) => {
        setPhase("error")
        setMessage(error.message)
      })
      .finally(() => {
        setExporting(null)
      })
  }
  const downloadFormSheet = async () => {
    if (!formApproval || exporting || !canExport("survey-form-setting-sheet")) return
    setExporting("sheet")
    try {
      await guardExport("survey-form-setting-sheet", async () => {})
      const localCenterX = settingNode?.local?.center?.x
      const formReport = await import("@/lib/ft-casting-report")
      const sheet = formReport.formSettingSheetPdf({
        approval: formApproval,
        segmentLabel: selectedLabel,
        stationX: typeof selectedStation === "number" && Number.isFinite(selectedStation) ? selectedStation : null,
        settingOutLocalXCenter: typeof localCenterX === "number" && Number.isFinite(localCenterX) ? localCenterX : null,
        selfReferenced: isSelfReferencedNode(refs, sheetNodeId),
        imageDataUrl: await formReport.formTravellerImageDataUrl(),
      })
      if (!sheet) return
      const url = URL.createObjectURL(new Blob([sheet.bytes], { type: "application/pdf" }))
      const link = document.createElement("a")
      link.href = url
      link.download = sheet.filename
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } finally {
      setExporting(null)
    }
  }
  const surveyLocked = submitted || !canEditSurvey
  return (
    <div className={`survey-page${surveyLocked ? " read-only" : ""}`}>
      <aside className="survey-side">
        <div className="survey-fields">
          <SavedProjectFields idPrefix="sv" selection={selection} />
        </div>
        {selection.notice ? <p className="note">{selection.notice}</p> : <>
        <h2 className="survey-list-title">Segment Status</h2>
        <div className="survey-node-head">
          <span>Segment</span>
          <span>Status</span>
          <span>Survey Date</span>
        </div>
        <div className="survey-node-list" role="listbox" aria-label="Segment nodes">
          {ids.map((id, index) => {
            const status = statusOf(id)
            const locked = status === "Not Cast"
            const date = segmentSurveyDate(stored?.nodes[id], status)
            const tone = status === "Not Cast" ? "not-cast" : status === "Ready" ? "ready" : "cast"
            return (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={id === activeId}
                aria-disabled={locked}
                className={`survey-status-${tone}${id === activeId ? " active" : ""}`}
                onClick={() => {
                  setFormNodeId(id)
                  if (locked) {
                    setPhase("error")
                    setMessage(NOT_CAST_MESSAGE)
                    return
                  }
                  setPhase("idle")
                  setMessage("")
                  onState({ ...state, surveys: withSurveyGroup(state.surveys, packed.key, groupIndex, id) })
                }}
              >
                <span>{nodeLabels[index] || id}</span>
                <span className="survey-status-pill">{status}</span>
                <span>{date || "—"}</span>
              </button>
            )
          })}
        </div>
        </>}
      </aside>
      {selection.notice ? null : <div className="survey-main">
        {requestedLocked ? <p className="note survey-warning">{NOT_CAST_MESSAGE}</p> : null}
        {activeId ? (
          <div className="survey-sheets">
            <section className="survey-sheet" aria-label="Target coordinates">
              <header className="survey-card-head target">
                <h2><PanelIcon name="target" />Target Coordinates</h2>
                <span className="survey-badge teal">Read only</span>
              </header>
              <div className="survey-card-body">
                <div className="survey-meta">
                  <div><span>Project</span><strong>{projectName || "—"}</strong></div>
                  <div><span>Package</span><strong>{packageName || "—"}</strong></div>
                  <div><span>Pier</span><strong>{pier || "—"}</strong></div>
                  <div><span>SEG. No.</span><strong>{segmentLabel || "—"}</strong></div>
                </div>
                <div className="survey-meta two">
                  <label className="span" htmlFor="sv-stage"><span>Target Stage</span><input id="sv-stage" readOnly title={stageLabel} value={stageLabel} /></label>
                  <div className="span"><span>Casting Approval Date</span><strong>{castingApprovalDate}</strong></div>
                </div>
                {!stageLabel ? <p className="note survey-warning">Select the Survey Stage for this segment on Control Line.</p> : null}
                {stageLabel && targetStageLine == null ? <p className="note survey-warning">No approved control line is available for this node at {stageLabel}.</p> : null}
                {stageLabel && historical && historical.stageName !== stageLabel ? <p className="note">Last submitted stage: {historical.stageName}</p> : null}
                <div className="survey-girder-wrap">
                  <BoxGirderSurveyDiagram segment={segmentLabel} />
                </div>
                <h3>Target Values</h3>
                <table className="survey-coordinate-table">
                  <thead>
                    <tr>
                      <th>CP</th>
                      <th>X (m)</th>
                      <th>Y (m)</th>
                      <th>Z (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {POINTS.map((point) => (
                      <tr key={point.cp}>
                        <th title={point.name}>{point.cp}</th>
                        <td>{fmt(shownTargetXY[point.side].x, 4)}</td>
                        <td>{fmt(shownTargetXY[point.side].y, 4)}</td>
                        <td>{fmt(shownTargetZ[point.side], 4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="survey-confirm-spacer" aria-hidden="true" />
                <div className="survey-submit-spacer" aria-hidden="true" />
              </div>
            </section>
            <section className="survey-sheet" aria-label="Survey coordinates">
              <header className="survey-card-head field">
                <h2><PanelIcon name="tripod" />Survey Coordinates</h2>
                <span className="survey-badge green">Field measurements</span>
              </header>
              <div className="survey-card-body">
                <div className="survey-meta">
                  <div><span>Project</span><strong>{projectName || "—"}</strong></div>
                  <div><span>Package</span><strong>{packageName || "—"}</strong></div>
                  <div><span>Pier</span><strong>{pier || "—"}</strong></div>
                  <div><span>SEG. No.</span><strong>{segmentLabel || "—"}</strong></div>
                </div>
                <div className="survey-meta three">
                  <label className="span" htmlFor="sv-survey-stage"><span>Target Stage</span><input id="sv-survey-stage" readOnly title={stageLabel} value={stageLabel} /></label>
                  <label htmlFor="sv-date">
                    <span>Survey Date</span>
                    <input
                      id="sv-date"
                      type="date"
                      readOnly
                      disabled={surveyLocked}
                      value={submitted ? draft.surveyedOn : surveySubmissionDay()}
                      onChange={(event) => { event.currentTarget.value = submitted ? draft.surveyedOn : surveySubmissionDay() }}
                      onKeyDown={(event) => event.preventDefault()}
                    />
                  </label>
                  <label htmlFor="sv-temp">
                    <span>Temperature (°C)</span>
                    <input
                      id="sv-temp"
                      inputMode="decimal"
                      readOnly={surveyLocked}
                      disabled={surveyLocked}
                      value={edit?.key === `${activeId}:temp` ? edit.text : fmt(draft.temperatureC, 1)}
                      onFocus={() => {
                        if (surveyLocked) return
                        setEdit({ key: `${activeId}:temp`, text: draft.temperatureC == null ? "" : String(draft.temperatureC) })
                      }}
                      onBlur={() => setEdit(null)}
                      onChange={(event) => {
                        setEdit({ key: `${activeId}:temp`, text: event.target.value })
                        saveDraft({ ...draft, temperatureC: readNumber(event.target.value) })
                      }}
                    />
                  </label>
                </div>
                <div className="survey-girder-wrap">
                  <BoxGirderSurveyDiagram segment={segmentLabel} />
                </div>
                <h3>Survey Values (Field Measurements)</h3>
                <table className="survey-coordinate-table editable">
                  <thead>
                    <tr>
                      <th>CP</th>
                      <th>X (m)</th>
                      <th>Y (m)</th>
                      <th>Z (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {POINTS.map((point) => (
                      <tr key={point.cp}>
                        <th title={point.name}>{point.cp}</th>
                        {(["x", "y", "z"] as SurveyField[]).map((field) => (
                          <td key={field}>
                            <input
                              aria-label={`${point.name} ${field.toUpperCase()}`}
                              inputMode="decimal"
                              readOnly={surveyLocked}
                              disabled={surveyLocked}
                              value={showNumber(point.side, field, draft[point.side][field])}
                              onFocus={() => {
                                if (surveyLocked) return
                                setPasteAt({ side: point.side, field })
                                setEdit({ key: `${activeId}:${point.side}:${field}`, text: draft[point.side][field] == null ? "" : String(draft[point.side][field]) })
                              }}
                              onBlur={() => setEdit(null)}
                              onPaste={onPaste}
                              onChange={(event) => {
                                setEdit({ key: `${activeId}:${point.side}:${field}`, text: event.target.value })
                                saveDraft({
                                  ...draft,
                                  [point.side]: { ...draft[point.side], [field]: readNumber(event.target.value) },
                                })
                              }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="survey-confirm">
                  {CONFIRMATION.map((item) => (
                    <label key={item.key} className="survey-confirm-box">
                      <span>{item.label}</span>
                      <input
                        aria-label={item.label}
                        readOnly={surveyLocked}
                        disabled={surveyLocked}
                        value={draft[item.key]}
                        onChange={(event) => saveDraft({ ...draft, [item.key]: event.target.value })}
                      />
                    </label>
                  ))}
                </div>
                {canSubmitSurvey || canCancelSurvey ? (
                  <div className="survey-submit-row">
                    <div className="survey-submit-actions">
                      {submitted && canCancelSurvey ? (
                        <button
                          type="button"
                          className="survey-cancel"
                          disabled={cancelPhase === "cancelling" || phase === "submitting"}
                          onClick={openCancelDialog}
                        >
                          Cancel Survey
                        </button>
                      ) : null}
                      {canSubmitSurvey ? (
                        <button
                          type="button"
                          className={submitted ? "survey-submit submitted" : "survey-submit"}
                          disabled={submitted || phase === "submitting" || cancelPhase === "cancelling" || !stageLabel || targetStageLine == null || previewTargetZ == null || !globalTargetsReady}
                          onClick={() => { void submit() }}
                        >
                          {submitted ? null : <SendIcon />}
                          {submitted ? "Survey Submitted" : phase === "submitting" ? "Submitting..." : "Submit Survey"}
                        </button>
                      ) : submitted ? (
                        <span className="survey-badge green">Survey Submitted</span>
                      ) : null}
                    </div>
                    {message ? <p className={phase === "error" ? "survey-note error" : "survey-note ok"}>{message}</p> : null}
                  </div>
                ) : submitted ? (
                  <p className="note"><span className="survey-badge green">Survey Submitted</span></p>
                ) : null}
              </div>
            </section>
          </div>
        ) : requestedLocked ? null : <p className="note">{ids.length ? "Select a segment that is Ready or Cast." : "This BCM has no segment nodes."}</p>}
        {showSurveyExports ? (
          <div className="survey-downloads">
            <div className="survey-download-row">
              <button type="button" className="survey-history-download" disabled={!canExport("survey-fabrication-status") || exporting !== null} onClick={downloadHistory}>
                <DownloadIcon />
                {exporting === "history" ? "Preparing PDF..." : "Download Fabrication Status Summary"}
              </button>
              <button type="button" className="survey-history-download" disabled={!canExport("survey-form-setting-sheet") || !formApproval || exporting !== null} onClick={() => { void downloadFormSheet() }}>
                <DownloadIcon />
                {exporting === "sheet" ? "Preparing PDF..." : "Download Form Setting Sheet"}
              </button>
            </div>
            {sheetNodeId && !formApproval ? <p className="survey-note error">{NO_APPROVED_FORM_SETTING_SHEET}</p> : null}
          </div>
        ) : null}
      </div>
      }
      {cancelDialog && typeof document !== "undefined"
        ? createPortal(
            <div className="survey-cancel-dialog survey-dialog" role="dialog" aria-modal="true" aria-labelledby="survey-cancel-title">
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  void confirmCancelSurvey()
                }}
              >
                <h2 id="survey-cancel-title">Cancel submitted survey</h2>
                <p>
                  This removes the submitted survey for <strong>{segmentLabel || activeId}</strong>. The segment returns to Ready when its
                  casting approval is still active. You can edit the measurements and submit again.
                </p>
                {cancelError ? <p className="survey-note error" role="alert">{cancelError}</p> : null}
                <div className="survey-dialog-actions">
                  <button
                    type="button"
                    className="survey-dialog-secondary"
                    disabled={cancelPhase === "cancelling"}
                    onClick={closeCancelDialog}
                  >
                    Keep survey
                  </button>
                  <button type="submit" className="survey-cancel" disabled={cancelPhase === "cancelling" || !canCancelSurvey}>
                    {cancelPhase === "cancelling" ? "Cancelling..." : "Cancel survey"}
                  </button>
                </div>
              </form>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
