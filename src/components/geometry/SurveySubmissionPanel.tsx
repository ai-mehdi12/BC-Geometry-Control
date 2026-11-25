"use client"

import { useState } from "react"
import { activeCastingApproval, approvedSurveyStage, castingApprovalsFor } from "@/lib/casting-approval"
import { deflectionGroupForState, methodBDeflectionReference, parseClipboardGrid } from "@/lib/construction-deflection"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { buildControlLineTable } from "@/lib/control-line"
import { readReferences } from "@/lib/geometry/casting-reference"
import { fmt, picture, readNumber, type AppState } from "@/lib/model"
import { buildErectionSheet, targetElevationM } from "@/lib/erection-sheet"
import { erectionHistoryPdf, erectionHistoryPdfFilename } from "@/lib/erection-history-report"
import { formSettingPierHeading, formSettingPierName, formSettingX } from "@/lib/form-setting-sheet"
import { BoxGirderSurveyDiagram } from "@/components/geometry/BoxGirderSurveyDiagram"
import { isSelfReferencedNode } from "@/lib/form-traveller"
import { formSettingSheetPdf, formTravellerImageDataUrl, NO_APPROVED_FORM_SETTING_SHEET } from "@/lib/ft-casting-report"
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
  submitNodeSurvey,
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
  onState,
  onSubmit,
}: {
  state: AppState
  approved: AppState
  labels: string[]
  onState: (next: AppState) => void
  onSubmit: (surveys: SurveyState) => Promise<{ ok: boolean; message: string }>
}) {
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null)
  const [pasteAt, setPasteAt] = useState<{ side: SurveySide; field: SurveyField }>({ side: "west", field: "x" })
  const [phase, setPhase] = useState<"idle" | "submitting" | "done" | "error">("idle")
  const [message, setMessage] = useState("")
  const [exporting, setExporting] = useState<"history" | "sheet" | null>(null)
  const [formNodeId, setFormNodeId] = useState<string | null>(null)
  const maxGroup = Math.max(0, labels.length - 1)
  const groupIndex = Math.min(state.surveys?.group || 0, maxGroup)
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
  })
  const ids = packed.ids
  const nodeLabels = packed.layout.nodes.map((node) => node.label)
  const projectName = approved.info.projectName || ""
  const packageName = approved.info.packageName || ""
  const stored = normalizeSurveys(state.surveys).byGroup[packed.key]
  const stageCatalog = control.stages.map((stage, index) => ({ id: String(index), name: String(stage.name || "").trim() }))
  const statusOf = (nodeId: string, bcmKey = packed.key, nodeRecord = stored?.nodes[nodeId]) => {
    const approval = activeCastingApproval(castingApprovalsFor(approved.castingApproval, approved.projectId, packageName, bcmKey, nodeId))
    return segmentSurveyStatus(nodeRecord, Boolean(approvedSurveyStage(approval, stageCatalog)))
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
  const fixedStage = approvedSurveyStage(casting, stages)
  const historical = record?.approved || null
  const stage = fixedStage ? stages.find((item) => item.id === fixedStage.stageId) || null : null
  const settingNode = settingOut.nodes.find((node) => node.id === activeId)
  const baseElevation = activeIndex >= 0 ? adjustedElevation(packed.layout.joints[activeIndex]?.z, adjustmentMm) : null
  const targetY = {
    west: stage && settingNode?.localReady ? settingNode.local?.west.y ?? null : null,
    center: stage && settingNode?.localReady ? settingNode.local?.center.y ?? null : null,
    east: stage && settingNode?.localReady ? settingNode.local?.east.y ?? null : null,
  }
  const line = stage ? stage.controlLineMm : !fixedStage && historical ? historical.controlLineMm : null
  const lineReady = line != null && Number.isFinite(line)
  const previewTargetZ = stage && lineReady ? targetElevationM(baseElevation, line) : null
  const shownTargetZ = stage
    ? { west: previewTargetZ, center: previewTargetZ, east: previewTargetZ }
    : !fixedStage && historical ? historical.targetZ : { west: null, center: null, east: null }
  const shownTargetY = stage ? targetY : !fixedStage && historical ? historical.targetY : { west: null, center: null, east: null }
  const stageLabel = stage?.name || (!fixedStage && historical ? historical.stageName : "")
  const segmentLabel = nodeLabels[activeIndex] || activeId
  const pier = formSettingPierName(segmentLabel) || formSettingPierHeading(segmentLabel)
  const station = packed.layout.localX[activeIndex]
  const targetX = formSettingX(typeof station === "number" && Number.isFinite(station) ? station : null)
  const NO_STAGE = "No approved survey stage is available for this joint. Please complete F/T Setting Target approval first."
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
    if (!fixedStage || !stage || stage.controlLineMm == null) {
      setPhase("error")
      setMessage(NO_STAGE)
      return
    }
    setPhase("submitting")
    setMessage("")
    const result = submitNodeSurvey({
      surveys: writeSurveyDraft(state.surveys, packed.key, activeId, { ...draft, stageId: fixedStage.stageId }),
      bcmKey: packed.key,
      nodeId: activeId,
      nodeLabel: segmentLabel,
      stageName: fixedStage.stageName,
      castingApprovalId: fixedStage.approvalId,
      controlLineMm: stage.controlLineMm,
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
  const sheetNodeId = formNodeId && ids.includes(formNodeId) ? formNodeId : requestedId
  const selectedIndex = ids.indexOf(sheetNodeId)
  const selectedLabel = nodeLabels[selectedIndex] || ""
  const selectedStation = packed.layout.localX[selectedIndex]
  const formApproval = activeCastingApproval(castingApprovalsFor(approved.castingApproval, approved.projectId, packageName, packed.key, sheetNodeId))
  const downloadHistory = () => {
    if (exporting) return
    setExporting("history")
    try {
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
      const bytes = erectionHistoryPdf({
        projectName,
        packageName,
        bcmLabel: labels[groupIndex] || "",
        generatedOn,
        sheet,
        statuses: sheet.nodes.map((node) => statusOf(node.id)),
        piers: packed.layout.piers,
        direction: packed.layout.direction,
        bcmLength: packed.layout.bcmLength,
      })
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
      const link = document.createElement("a")
      link.href = url
      link.download = erectionHistoryPdfFilename(projectName, packageName)
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } finally {
      setExporting(null)
    }
  }
  const downloadFormSheet = async () => {
    if (!formApproval || exporting) return
    setExporting("sheet")
    try {
      const sheet = formSettingSheetPdf({
        approval: formApproval,
        segmentLabel: selectedLabel,
        stationX: typeof selectedStation === "number" && Number.isFinite(selectedStation) ? selectedStation : null,
        selfReferenced: isSelfReferencedNode(refs, sheetNodeId),
        imageDataUrl: await formTravellerImageDataUrl(),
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
  return (
    <div className="survey-page">
      <aside className="survey-side">
        <div className="survey-fields">
          <label htmlFor="sv-project">Project</label>
          <input id="sv-project" readOnly value={approved.info.projectName || ""} />
          <label htmlFor="sv-package">Package</label>
          <input id="sv-package" readOnly value={approved.info.packageName || ""} />
          <label htmlFor="sv-group">BCM</label>
          <select id="sv-group" value={String(groupIndex)} onChange={(event) => {
            setPhase("idle")
            setMessage("")
            setFormNodeId(null)
            const group = Number(event.target.value) || 0
            const nextPacked = controlLayoutForGroup(approved, group)
            const nextStored = normalizeSurveys(state.surveys).byGroup[nextPacked.key]
            const current = nextStored?.selectedId || ""
            const selected = nextPacked.ids.includes(current) ? current : nextPacked.ids[0] || ""
            onState({ ...state, surveys: withSurveyGroup(state.surveys, nextPacked.key, group, selected) })
          }}>
            {labels.map((label, index) => (
              <option key={index} value={String(index)}>{label}</option>
            ))}
          </select>
        </div>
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
      </aside>
      <div className="survey-main">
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
                  <div className="span"><span>Stage-specific Control Line</span><strong>{lineReady ? `${fmt(line, 3)} mm` : "—"}</strong></div>
                </div>
                {!stage ? <p className="note survey-warning">{NO_STAGE}</p> : null}
                {stage && !lineReady ? <p className="note survey-warning">No approved control line is available for this node at {stage.name}.</p> : null}
                {stage && historical && historical.stageName !== stage.name ? <p className="note">Last submitted stage: {historical.stageName}</p> : null}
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
                        <td>{fmt(targetX[point.side], 4)}</td>
                        <td>{fmt(shownTargetY[point.side], 4)}</td>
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
                    <input id="sv-date" type="date" readOnly={submitted} disabled={submitted} value={draft.surveyedOn} onChange={(event) => saveDraft({ ...draft, surveyedOn: event.target.value })} />
                  </label>
                  <label htmlFor="sv-temp">
                    <span>Temperature (°C)</span>
                    <input
                      id="sv-temp"
                      inputMode="decimal"
                      readOnly={submitted}
                      disabled={submitted}
                      value={edit?.key === `${activeId}:temp` ? edit.text : fmt(draft.temperatureC, 1)}
                      onFocus={() => {
                        if (submitted) return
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
                              readOnly={submitted}
                              disabled={submitted}
                              value={showNumber(point.side, field, draft[point.side][field])}
                              onFocus={() => {
                                if (submitted) return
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
                        readOnly={submitted}
                        disabled={submitted}
                        value={draft[item.key]}
                        onChange={(event) => saveDraft({ ...draft, [item.key]: event.target.value })}
                      />
                    </label>
                  ))}
                </div>
                <div className="survey-submit-row">
                  <button type="button" className={submitted ? "survey-submit submitted" : "survey-submit"} disabled={submitted || phase === "submitting" || !stage || !lineReady || previewTargetZ == null || targetY.west == null || targetY.center == null || targetY.east == null} onClick={() => { void submit() }}>
                    {submitted ? null : <SendIcon />}
                    {submitted ? "Survey Submitted" : phase === "submitting" ? "Submitting..." : "Submit Survey"}
                  </button>
                  {message ? <p className={phase === "error" ? "survey-note error" : "survey-note ok"}>{message}</p> : null}
                </div>
              </div>
            </section>
          </div>
        ) : requestedLocked ? null : <p className="note">{ids.length ? "Select a segment that is Ready or Cast." : "This BCM has no segment nodes."}</p>}
        <div className="survey-downloads">
          <div className="survey-download-row">
            <button type="button" className="survey-history-download" disabled={exporting !== null} onClick={downloadHistory}>
              <DownloadIcon />
              {exporting === "history" ? "Preparing PDF..." : "Download Fabrication Status Summary"}
            </button>
            <button type="button" className="survey-history-download" disabled={!formApproval || exporting !== null} onClick={() => { void downloadFormSheet() }}>
              <DownloadIcon />
              {exporting === "sheet" ? "Preparing PDF..." : "Download Form Setting Sheet"}
            </button>
          </div>
          {sheetNodeId && !formApproval ? <p className="survey-note error">{NO_APPROVED_FORM_SETTING_SHEET}</p> : null}
        </div>
      </div>
    </div>
  )
}
