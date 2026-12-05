"use client"

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react"
import {
  activeCastingApproval,
  approveCastingRecord,
  cancelCastingApproval,
  castingApprovalGate,
  castingApprovalsFor,
  castingWorkflow,
  latestCastingApproval,
  type CastingApprovalState,
} from "@/lib/casting-approval"
import { deflectionGroupForState, methodBDeflectionReference } from "@/lib/construction-deflection"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { buildErectionSheet, erectionErrorMm } from "@/lib/erection-sheet"
import { formSettingSheetPdf, formTravellerImageDataUrl } from "@/lib/ft-casting-report"
import { FormSettingSheet } from "@/components/geometry/FormSettingSheet"
import { FormTravellerFigure } from "@/components/geometry/FormTravellerFigure"
import { formSettingDate, formSettingPierHeading, formSettingSheetTargetTable } from "@/lib/form-setting-sheet"
import {
  approveFormTraveller,
  cantileverPredecessor,
  emptyFtTriple,
  ftRecordNeedsReview,
  isSelfReferencedNode,
  ftDisplayTargetGlobalX,
  ftDisplayTargetGlobalY,
  ftSettingOutGlobal,
  ftSurveyChoiceLabel,
  ftTargetTripleY,
  ftTargetTripleZ,
  normalizeFormTraveller,
  selectFormTravellerNode,
  writeFormTravellerDraft,
  type FtDraft,
  type FtState,
  type FtTriple,
} from "@/lib/form-traveller"
import { useAuth } from "@/components/auth/AuthProvider"
import { guardExport } from "@/lib/auth/export-guard"
import { fmt, picture, readNumber, type AppState } from "@/lib/model"
import { approvedAdjustmentMm, approvedCamberByNode, buildSettingOutTable, type SettingOutNode } from "@/lib/setting-out"
import { chosenErectionRecords, erectionRecords, surveyGlobalFromSnapshot, surveySnapshotForRecord, surveyTargetGlobalXY } from "@/lib/survey-submission"
import { SavedProjectFields, type ProjectSelection } from "./SavedProjectFields"

const SIDES = ["west", "center", "east"] as const

function show(value: number | null, digits: number) {
  return value == null ? "" : fmt(value, digits)
}

function settingPair(node: SettingOutNode | undefined): { z: FtTriple; y: FtTriple } {
  const zOf = (side: (typeof SIDES)[number]) => node?.global[side].z ?? null
  const yOf = (side: (typeof SIDES)[number]) => (node?.localReady ? node.local?.[side].y ?? null : null)
  return {
    z: { west: zOf("west"), center: zOf("center"), east: zOf("east") },
    y: { west: yOf("west"), center: yOf("center"), east: yOf("east") },
  }
}

function sameTriple(left: FtTriple, right: FtTriple) {
  return left.west === right.west && left.center === right.center && left.east === right.east
}

function sideTriple(value: { west?: number | null; center?: number | null; east?: number | null } | undefined): FtTriple {
  return { west: value?.west ?? null, center: value?.center ?? null, east: value?.east ?? null }
}

function CorrectionInput({ value, disabled, onValue }: { value: number | null; disabled?: boolean; onValue: (value: number | null) => void }) {
  const [text, setText] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const shown = text ?? show(value, 3)
  return (
    <input
      inputMode="decimal"
      aria-invalid={invalid || undefined}
      disabled={disabled}
      value={shown}
      onFocus={() => {
        setInvalid(false)
        setText(show(value, 3))
      }}
      onChange={(event) => {
        const raw = event.target.value
        setInvalid(false)
        setText(raw)
        if (raw.trim() === "") {
          onValue(null)
          return
        }
        const next = readNumber(raw)
        if (next != null) onValue(next)
      }}
      onBlur={() => {
        const raw = text ?? ""
        if (raw.trim() === "") {
          onValue(null)
          setInvalid(false)
          setText(null)
          return
        }
        const next = readNumber(raw)
        if (next == null) {
          setInvalid(true)
          return
        }
        onValue(next)
        setInvalid(false)
        setText(null)
      }}
    />
  )
}

function FittedTravellerDrawing({ existingLabel, nextLabel }: { existingLabel: string; nextLabel: string }) {
  const host = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const hostEl = host.current
    const frameEl = frame.current
    if (!hostEl || !frameEl) return
    const apply = () => {
      const stacked = window.matchMedia("(max-width: 860px)").matches
      frameEl.style.width = ""
      frameEl.style.maxWidth = ""
      if (stacked) {
        frameEl.style.width = "100%"
        return
      }
      const hostW = hostEl.clientWidth
      if (hostW <= 0) return
      frameEl.style.width = `${Math.max(0, Math.floor(hostW))}px`
      frameEl.style.maxWidth = "100%"
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(hostEl)
    const img = frameEl.querySelector("img")
    img?.addEventListener("load", apply)
    return () => {
      observer.disconnect()
      img?.removeEventListener("load", apply)
    }
  }, [existingLabel, nextLabel])
  return (
    <div className="ft-preview-drawing" ref={host} aria-label="Form traveller illustration">
      <div className="ft-preview-drawing-frame" ref={frame}>
        <FormTravellerFigure existingLabel={existingLabel} nextLabel={nextLabel} />
      </div>
    </div>
  )
}

function FittedFormSheet(props: ComponentProps<typeof FormSettingSheet>) {
  const host = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const hostEl = host.current
    const sheet = frame.current
    if (!hostEl || !sheet) return
    const apply = () => {
      const stacked = window.matchMedia("(max-width: 860px)").matches
      sheet.style.transform = ""
      sheet.style.width = ""
      sheet.style.height = ""
      if (stacked) {
        sheet.style.width = "100%"
        return
      }
      sheet.style.width = "100%"
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(hostEl)
    const media = window.matchMedia("(max-width: 860px)")
    media.addEventListener("change", apply)
    return () => {
      observer.disconnect()
      media.removeEventListener("change", apply)
    }
  })
  return (
    <div className="ft-preview-fit" ref={host}>
      <div className="ft-preview-frame" ref={frame}>
        <FormSettingSheet {...props} preview showTravellerDrawing={false} />
      </div>
    </div>
  )
}

export function FormTravellerPanel({
  state,
  approved,
  labels,
  selection,
  onState,
  onApply,
  onCommitApproval,
}: {
  state: AppState
  approved: AppState
  labels: string[]
  selection: ProjectSelection
  onState: (next: AppState) => void
  onApply: (formTraveller: FtState) => Promise<{ ok: boolean; message: string }>
  onCommitApproval: (castingApproval: CastingApprovalState) => Promise<{ ok: boolean; message: string; state: AppState | null }>
}) {
  const { user, canApproveCasting, canCancelCasting, canExport, showEngineeringActions, showEngineeringExports } = useAuth()
  const [message, setMessage] = useState("")
  const [phase, setPhase] = useState<"idle" | "saving" | "done" | "error">("idle")
  const [dialog, setDialog] = useState<"" | "approve" | "cancel">("")
  const [reason, setReason] = useState("")
  const [confirmSurvey, setConfirmSurvey] = useState(false)
  const [approvalPhase, setApprovalPhase] = useState<"idle" | "approving" | "cancelling" | "exporting">("idle")
  const approvalBusy = useRef(false)
  const correctionsRef = useRef<FtDraft | null>(null)
  const stored = normalizeFormTraveller(state.formTraveller)
  const maxGroup = Math.max(0, labels.length - 1)
  const groupIndex = Math.min(selection.bcmIndex ?? 0, maxGroup)
  const packed = controlLayoutForGroup(approved, groupIndex)
  const approvedView = picture({ ...approved, segment: { ...approved.segment, group: groupIndex } })
  const nodeLabels = packed.layout.nodes.map((node) => node.label)
  const sequence = packed.ids.map((id, index) => ({
    id,
    label: nodeLabels[index] || "",
    station: Number(packed.layout.joints[index]?.station),
  }))
  const group = stored.byGroup[packed.key]
  const nextId = sequence.some((node) => node.id === group?.selectedNextId) ? group?.selectedNextId || "" : sequence[1]?.id || sequence[0]?.id || ""
  const nextIndex = Math.max(0, sequence.findIndex((node) => node.id === nextId))
  const predecessor = cantileverPredecessor(sequence, packed.layout.piers, nextId)
  const selfReferenced = isSelfReferencedNode(approvedView.group.references, nextId)
  const nodeState = group?.nodes[nextId]
  const saved = nodeState?.approved || null
  const draft = nodeState?.draft || null
  const existingId = selfReferenced ? "" : draft?.existingNodeId || (!draft && saved?.existingNodeId) || predecessor.existingId || ""
  const existingChoices = selfReferenced
    ? []
    : predecessor.ambiguous
      ? sequence.filter((node) => predecessor.candidateIds.includes(node.id))
      : sequence.filter((node) => node.id === existingId)
  const records = selfReferenced ? [] : erectionRecords(approved.surveys, packed.key).filter((record) => record.nodeId === existingId)
  const surveyId = selfReferenced ? "" : draft?.surveyRecordId || (!draft && saved?.surveyRecordId) || records[records.length - 1]?.recordId || ""
  const survey = selfReferenced ? null : chosenErectionRecords(records, surveyId ? { [existingId]: surveyId } : {})[0] || null
  const reference = methodBDeflectionReference(approved, groupIndex)
  const historyTable = buildSettingOutTable({
    labels: nodeLabels,
    joints: packed.layout.joints,
    ids: packed.ids,
    references: approvedView.group.references,
    geom: packed.geom,
    adjustmentMm: approvedAdjustmentMm(approved.settingOut, packed.key),
    methodLocalX: reference.localX,
  })
  const settingTable = buildSettingOutTable({
    labels: nodeLabels,
    joints: packed.layout.joints,
    ids: packed.ids,
    references: approvedView.group.references,
    geom: packed.geom,
    adjustmentMm: approvedAdjustmentMm(approved.settingOut, packed.key),
    approvedCambers: approvedCamberByNode(approved.controlLine?.byGroup?.[packed.key], packed.ids),
    methodLocalX: reference.localX,
  })
  const history = selfReferenced ? undefined : buildErectionSheet({
    ids: packed.ids,
    labels: nodeLabels,
    stationX: packed.layout.localX,
    settingOut: historyTable,
    surveys: chosenErectionRecords(erectionRecords(approved.surveys, packed.key), existingId ? { [existingId]: surveyId } : {}),
  }).nodes.find((node) => node.id === existingId)
  const nextSettingNode = settingTable.nodes.find((node) => node.id === nextId)
  const nextSettingLocalCenterX = nextSettingNode?.local?.center?.x
  const setting = settingPair(nextSettingNode)
  const settingGlobal = ftSettingOutGlobal(nextSettingNode)
  const existingSettingNode = historyTable.nodes.find((node) => node.id === existingId)
  const deflection = deflectionGroupForState(
    { ...approved, constructionDeflection: { ...approved.constructionDeflection, group: groupIndex } },
    reference.labels,
    reference.ids,
    reference.legacyFinalLabel,
  )
  const surveyStages = deflection.stages.map((stage, index) => ({ id: String(index), name: String(stage.name || "").trim() })).filter((stage) => stage.name)
  const corrections: FtDraft = draft || {
    existingNodeId: existingId,
    surveyRecordId: surveyId,
    surveyStageId: saved?.surveyStageId || "",
    surveyStageName: saved?.surveyStageName || "",
    siteZ: saved?.siteZ || emptyFtTriple(),
    siteY: saved?.siteY || emptyFtTriple(),
    wetConcreteZ: saved?.wetConcreteZ || emptyFtTriple(),
  }
  correctionsRef.current = corrections
  const previewZ = ftTargetTripleZ(setting.z, corrections.siteZ, corrections.wetConcreteZ)
  const previewY = ftTargetTripleY(setting.y, corrections.siteY)
  const correctionsDirty = !saved || !sameTriple(corrections.siteZ, saved.siteZ) || !sameTriple(corrections.siteY, saved.siteY) || !sameTriple(corrections.wetConcreteZ, saved.wetConcreteZ)
  const targetZ = saved && !correctionsDirty ? saved.targetZ : previewZ
  const targetY = saved && !correctionsDirty ? saved.targetY : previewY
  const review = Boolean(saved) && ftRecordNeedsReview(saved, { existingNodeId: selfReferenced ? "" : existingId, surveyRecordId: selfReferenced ? "" : survey?.recordId || "", settingOutZ: setting.z, settingOutY: setting.y })
  const pending = draft
  const unsaved = pending != null && (
    !saved ||
    pending.existingNodeId !== saved.existingNodeId ||
    pending.surveyRecordId !== saved.surveyRecordId ||
    pending.surveyStageId !== saved.surveyStageId ||
    pending.surveyStageName !== saved.surveyStageName ||
    !sameTriple(pending.siteZ, saved.siteZ) ||
    !sameTriple(pending.siteY, saved.siteY) ||
    !sameTriple(pending.wetConcreteZ, saved.wetConcreteZ)
  )
  const approvalRecords = castingApprovalsFor(state.castingApproval, approved.projectId, approved.info.packageName || "", packed.key, nextId)
  const activeApproval = activeCastingApproval(approvalRecords)
  const latestApproval = latestCastingApproval(approvalRecords)
  const nextStation = Number(packed.layout.localX[nextIndex])
  const frozen = activeApproval?.formSetting || null
  const sheetSegment = frozen?.segment || sequence[nextIndex]?.label || ""
  const sheetPier = frozen?.pier || formSettingPierHeading(sheetSegment)
  const locked = Boolean(activeApproval)
  const inputsLocked = locked || !showEngineeringActions
  const workflow = castingWorkflow({ saved: Boolean(saved), unsaved, records: approvalRecords })
  const gate = castingApprovalGate({ record: saved, unsaved, saving: phase === "saving", records: approvalRecords, selfReferenced })
  const shownSettingGlobal = ftSettingOutGlobal(nextSettingNode)
  const shownSettingZ = activeApproval?.settingOutZ || setting.z
  const shownSiteZ = activeApproval?.siteZ || corrections.siteZ
  const shownSiteY = activeApproval?.siteY || corrections.siteY
  const shownWetZ = activeApproval?.wetConcreteZ || corrections.wetConcreteZ
  const shownTargetZ = activeApproval?.targetZ || targetZ
  const shownTargetGlobalX = ftDisplayTargetGlobalX(settingGlobal.x)
  const shownTargetGlobalY = ftDisplayTargetGlobalY(settingGlobal.y, shownSiteY)
  const previewSheetCoords = formSettingSheetTargetTable({
    globalX: shownTargetGlobalX,
    globalY: shownTargetGlobalY,
    targetZ: shownTargetZ,
  })
  const sheetX = frozen?.x ?? previewSheetCoords.x
  const sheetY = frozen?.y ?? previewSheetCoords.y
  const sheetZ = frozen?.z ?? previewSheetCoords.z
  const surveySnapshot = survey?.recordId ? surveySnapshotForRecord(approved.surveys, packed.key, survey.recordId) : null
  const historyTargetGlobal = surveyTargetGlobalXY(existingSettingNode)
  const historyTargetZ = sideTriple(history?.targetZ)
  const historySurveyGlobal = surveyGlobalFromSnapshot(surveySnapshot)
  const historyErrorX = {
    west: erectionErrorMm(historyTargetGlobal.west.x, historySurveyGlobal.x.west),
    center: erectionErrorMm(historyTargetGlobal.center.x, historySurveyGlobal.x.center),
    east: erectionErrorMm(historyTargetGlobal.east.x, historySurveyGlobal.x.east),
  }
  const historyErrorY = {
    west: erectionErrorMm(historyTargetGlobal.west.y, historySurveyGlobal.y.west),
    center: erectionErrorMm(historyTargetGlobal.center.y, historySurveyGlobal.y.center),
    east: erectionErrorMm(historyTargetGlobal.east.y, historySurveyGlobal.y.east),
  }
  const historyErrorZ = sideTriple(history?.errorZ)
  const replace = (next: FtState) => onState({ ...state, formTraveller: next })
  const writeDraft = (patch: Partial<FtDraft>) => {
    if (inputsLocked) return
    const base = correctionsRef.current ?? corrections
    const next: FtDraft = {
      existingNodeId: patch.existingNodeId ?? base.existingNodeId,
      surveyRecordId: patch.surveyRecordId ?? base.surveyRecordId,
      surveyStageId: patch.surveyStageId ?? base.surveyStageId,
      surveyStageName: patch.surveyStageName ?? base.surveyStageName,
      siteZ: patch.siteZ ?? base.siteZ,
      siteY: patch.siteY ?? base.siteY,
      wetConcreteZ: patch.wetConcreteZ ?? base.wetConcreteZ,
    }
    correctionsRef.current = next
    replace(writeFormTravellerDraft(stored, packed.key, nextId, next))
    setPhase("idle")
    setMessage("")
  }
  const apply = async () => {
    if (phase === "saving" || locked) return
    const chosenStage = surveyStages.find((stage) => stage.id === corrections.surveyStageId && stage.name === corrections.surveyStageName)
    if (!chosenStage) {
      setPhase("error")
      setMessage("Select a survey stage for the next joint.")
      return
    }
    const result = approveFormTraveller({
      state: stored,
      projectId: approved.projectId,
      packageName: approved.info.packageName || "",
      bcmKey: packed.key,
      nextNodeId: nextId,
      nextLabel: sequence[nextIndex]?.label || "",
      existingNodeId: selfReferenced ? "" : existingId,
      surveyRecordId: selfReferenced ? "" : survey?.recordId || "",
      stageName: selfReferenced ? "" : survey?.stageName || history?.stageName || "",
      surveyStageId: chosenStage.id,
      surveyStageName: chosenStage.name,
      surveyedOn: selfReferenced ? "" : survey?.surveyedOn || history?.surveyedOn || "",
      selfReferenced,
      settingOutZ: setting.z,
      settingOutY: setting.y,
      siteZ: corrections.siteZ,
      siteY: corrections.siteY,
      wetConcreteZ: corrections.wetConcreteZ,
    })
    if (!result.ok) {
      setPhase("error")
      setMessage(result.message)
      return
    }
    setPhase("saving")
    const savedResult = await onApply(result.state)
    if (!savedResult.ok) {
      setPhase("error")
      setMessage(savedResult.message)
      return
    }
    setPhase("done")
    setMessage("F/T setting saved.")
  }
  const confirmApprove = async () => {
    if (!saved || approvalBusy.current || locked) return
    const ready = castingApprovalGate({ record: saved, unsaved, saving: phase === "saving", records: approvalRecords, selfReferenced })
    if (!ready.ok) {
      setMessage(ready.message)
      return
    }
    if (ready.missingSurvey && !confirmSurvey) {
      setMessage("Confirm that the existing segment has no submitted survey before approval.")
      return
    }
    const outcome = approveCastingRecord({
      state: state.castingApproval,
      record: saved,
      projectName: approved.info.projectName || "",
      history: {
        targetZ: historyTargetZ,
        targetY: sideTriple(history?.targetY),
        surveyZ: historySurveyGlobal.z,
        surveyY: historySurveyGlobal.y,
        errorZ: historyErrorZ,
        errorY: historyErrorY,
      },
      bcmLabel: labels[groupIndex] || packed.key,
      existingLabel: selfReferenced ? "" : sequence.find((node) => node.id === existingId)?.label || "",
      nextLabel: sequence[nextIndex]?.label || "",
      formSetting: {
        pier: formSettingPierHeading(sequence[nextIndex]?.label || ""),
        segment: sequence[nextIndex]?.label || "",
        ...formSettingSheetTargetTable({
          globalX: ftDisplayTargetGlobalX(settingGlobal.x),
          globalY: ftDisplayTargetGlobalY(settingGlobal.y, saved.siteY),
          targetZ: saved.targetZ,
        }),
      },
      actor: { userId: user?.id ?? null },
      role: user?.role ?? null,
      confirmMissingSurvey: ready.missingSurvey,
      selfReferenced,
    })
    if (!outcome.ok) {
      setMessage(outcome.message)
      return
    }
    approvalBusy.current = true
    setApprovalPhase("approving")
    const result = await onCommitApproval(outcome.state)
    approvalBusy.current = false
    setApprovalPhase("idle")
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDialog("")
    setConfirmSurvey(false)
    setMessage("Approved for Casting.")
  }
  const confirmCancel = async () => {
    if (approvalBusy.current || !activeApproval) return
    const outcome = cancelCastingApproval({
      state: state.castingApproval,
      projectId: approved.projectId,
      packageName: approved.info.packageName || "",
      bcmKey: packed.key,
      nextNodeId: nextId,
      reason,
      actor: { userId: user?.id ?? null },
      role: user?.role ?? null,
    })
    if (!outcome.ok) {
      setMessage(outcome.message)
      return
    }
    approvalBusy.current = true
    setApprovalPhase("cancelling")
    const result = await onCommitApproval(outcome.state)
    approvalBusy.current = false
    setApprovalPhase("idle")
    if (!result.ok || !result.state) {
      setMessage(result.message)
      return
    }
    const source = outcome.approval
    onState({
      ...result.state,
      formTraveller: writeFormTravellerDraft(normalizeFormTraveller(result.state.formTraveller), packed.key, nextId, {
        existingNodeId: source.existingNodeId,
        surveyRecordId: source.surveyRecordId,
        surveyStageId: source.surveyStageId,
        surveyStageName: source.surveyStageName,
        siteZ: source.siteZ,
        siteY: source.siteY,
        wetConcreteZ: source.wetConcreteZ,
      }),
    })
    setDialog("")
    setReason("")
    setMessage("Casting approval cancelled. Apply the revised setting before approving again.")
  }
  const exportPdf = async () => {
    if (!activeApproval || approvalBusy.current || !canExport("ft-casting-pdf")) return
    approvalBusy.current = true
    setApprovalPhase("exporting")
    try {
      await guardExport("ft-casting-pdf", async () => {})
      const sheet = formSettingSheetPdf({
        approval: activeApproval,
        segmentLabel: sequence[nextIndex]?.label || "",
        stationX: Number.isFinite(nextStation) ? nextStation : null,
        settingOutLocalXCenter:
          typeof nextSettingLocalCenterX === "number" && Number.isFinite(nextSettingLocalCenterX) ? nextSettingLocalCenterX : null,
        selfReferenced,
        imageDataUrl: await formTravellerImageDataUrl(),
      })
      if (!sheet) return
      const url = URL.createObjectURL(new Blob([sheet.bytes], { type: "application/pdf" }))
      const link = document.createElement("a")
      link.href = url
      link.download = sheet.filename
      link.click()
      URL.revokeObjectURL(url)
      setMessage("Form setting coordinate sheet exported.")
    } finally {
      approvalBusy.current = false
      setApprovalPhase("idle")
    }
  }
  const statusText = locked && activeApproval
    ? `Approved for Casting — Revision ${activeApproval.revision} — ${activeApproval.approvedAt}`
    : workflow === "cancelled" && latestApproval
      ? `Cancelled — Revision ${latestApproval.revision} is not valid for casting.`
      : workflow === "saved"
        ? "Saved. Not approved for casting."
        : "Draft. Apply the F/T setting before approval."

  return (
    <div className={selection.notice ? "ft-page ft-page-notice" : "ft-page"}>
      <aside className="ft-side">
        <h2 className="ft-card-title">Project & Survey Selection</h2>
        <div className="ft-fields">
          <SavedProjectFields idPrefix="ft" selection={selection} />
          {selection.notice ? <p className="note">{selection.notice}</p> : <>
          <label htmlFor="ft-next">Next Segment Joint [N+1]</label>
          <select className="view-nav" id="ft-next" value={nextId} onChange={(event) => replace(selectFormTravellerNode(stored, packed.key, event.target.value))}>
            {sequence.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
          </select>
          <label htmlFor="ft-survey-stage">Select Survey Stage for Joint [N+1]</label>
          <select
            id="ft-survey-stage"
            value={locked ? activeApproval?.surveyStageId || "" : corrections.surveyStageId}
            disabled={inputsLocked || !surveyStages.length}
            onChange={(event) => {
              const stage = surveyStages.find((item) => item.id === event.target.value)
              writeDraft({ surveyStageId: stage?.id || "", surveyStageName: stage?.name || "" })
            }}
          >
            <option value="">{surveyStages.length ? "Select a stage" : "No construction stages"}</option>
            {surveyStages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
            {locked && activeApproval?.surveyStageId && !surveyStages.some((stage) => stage.id === activeApproval.surveyStageId) ? (
              <option value={activeApproval.surveyStageId}>{activeApproval.surveyStageName || activeApproval.surveyStageId}</option>
            ) : null}
          </select>
          {selfReferenced ? (
            <p className="note">Initial reference node — no preceding segment joint.</p>
          ) : (
            <>
              <label htmlFor="ft-existing">Existing Segment Joint [N]</label>
              <select
                id="ft-existing"
                value={existingId}
                disabled={!predecessor.ambiguous || inputsLocked}
                onChange={(event) => writeDraft({ existingNodeId: event.target.value, surveyRecordId: "" })}
              >
                {!existingId ? <option value="">Select the existing joint</option> : null}
                {(existingChoices.length ? existingChoices : sequence.filter((node) => node.id !== nextId)).map((node) => (
                  <option key={node.id} value={node.id}>{node.label}</option>
                ))}
              </select>
              <label htmlFor="ft-stage">Selected Survey Record of Existing Joint [N]</label>
              <select id="ft-stage" value={survey?.recordId || ""} disabled={!records.length || inputsLocked} onChange={(event) => writeDraft({ surveyRecordId: event.target.value })}>
                {!records.length ? <option value="">No submitted survey</option> : null}
                {records.map((record) => (
                  <option key={record.recordId || record.stageId} value={record.recordId}>{ftSurveyChoiceLabel(record, records)}</option>
                ))}
              </select>
              <label htmlFor="ft-date">Survey Date of selected [N] record</label>
              <input id="ft-date" readOnly value={history?.surveyedOn || ""} />
            </>
          )}
          {showEngineeringActions ? (
            <>
              <button type="button" className="ft-apply" onClick={() => { void apply() }} disabled={phase === "saving" || Boolean(activeApproval)}>{phase === "saving" ? "Saving..." : "Apply"}</button>
              <span className={unsaved ? "save-state unsaved" : "save-state"}>{unsaved ? "Unsaved changes" : "Saved"}</span>
            </>
          ) : null}
          {message ? <p className={phase === "error" ? "note warn" : "note"}>{message}</p> : null}
          </>}
        </div>
      </aside>
      {selection.notice ? null : <div className="ft-main">
        <section className="ft-block">
          {selfReferenced ? <h2 className="ft-card-title">Initial Reference Node — No Existing Segment Data</h2> : (
            <>
              <h2 className="ft-card-title">Existing Segment [{sequence.find((node) => node.id === existingId)?.label || "N"}]</h2>
              <div className="ft-block-body">
              {!survey ? <p className="note">No submitted survey record is available for this existing segment joint.</p> : null}
              <table className="ft-table">
                <colgroup>
                  <col className="ft-col-item" />
                  <col className="ft-col-desc" />
                  <col className="ft-col-unit" />
                  <col className="ft-col-side" />
                  <col className="ft-col-side" />
                  <col className="ft-col-side" />
                </colgroup>
                <thead>
                  <tr>
                    <th className="ft-item">Item</th>
                    <th>Description</th>
                    <th>Unit</th>
                    <th>West</th>
                    <th>Center</th>
                    <th>East</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th className="ft-item" rowSpan={3}>Target Elevation</th>
                    <td>Global X</td>
                    <td>m</td>
                    {SIDES.map((side) => <td key={side}>{show(historyTargetGlobal[side].x, 4)}</td>)}
                  </tr>
                  <tr>
                    <td>Global Y</td>
                    <td>m</td>
                    {SIDES.map((side) => <td key={side}>{show(historyTargetGlobal[side].y, 4)}</td>)}
                  </tr>
                  <tr>
                    <td>Vertical (Z)</td>
                    <td>m</td>
                    {SIDES.map((side) => <td key={side}>{show(historyTargetZ[side], 4)}</td>)}
                  </tr>
                  <tr>
                    <th className="ft-item" rowSpan={3}>Survey</th>
                    <td>Global X</td>
                    <td>m</td>
                    {SIDES.map((side) => <td key={side}>{show(historySurveyGlobal.x[side], 4)}</td>)}
                  </tr>
                  <tr>
                    <td>Global Y</td>
                    <td>m</td>
                    {SIDES.map((side) => <td key={side}>{show(historySurveyGlobal.y[side], 4)}</td>)}
                  </tr>
                  <tr>
                    <td>Vertical (Z)</td>
                    <td>m</td>
                    {SIDES.map((side) => <td key={side}>{show(historySurveyGlobal.z[side], 4)}</td>)}
                  </tr>
                  <tr>
                    <th className="ft-item" rowSpan={3}>Erection Error</th>
                    <td>X</td>
                    <td>mm</td>
                    {SIDES.map((side) => <td key={side}>{show(historyErrorX[side], 3)}</td>)}
                  </tr>
                  <tr>
                    <td>Y</td>
                    <td>mm</td>
                    {SIDES.map((side) => <td key={side}>{show(historyErrorY[side], 3)}</td>)}
                  </tr>
                  <tr>
                    <td>Z</td>
                    <td>mm</td>
                    {SIDES.map((side) => <td key={side}>{show(historyErrorZ[side], 3)}</td>)}
                  </tr>
                </tbody>
              </table>
              </div>
            </>
          )}
        </section>
        <section className="ft-block ft-block-ft">
          <h2 className="ft-card-title">F/T Setting for Segment [{sequence[nextIndex]?.label || "N+1"}]</h2>
          <div className="ft-block-body">
          {review && !locked ? <p className="note">The saved F/T setting was approved from different setting-out coordinates or a different survey record. It is unchanged until Apply.</p> : null}
          <p className={locked ? "ft-status approved" : "ft-status"} data-casting-status={workflow}>{statusText}</p>
          <table className="ft-table">
            <colgroup>
              <col className="ft-col-item" />
              <col className="ft-col-desc" />
              <col className="ft-col-unit" />
              <col className="ft-col-side" />
              <col className="ft-col-side" />
              <col className="ft-col-side" />
            </colgroup>
            <thead>
              <tr>
                <th className="ft-item">Item</th>
                <th>Description</th>
                <th>Unit</th>
                <th>West</th>
                <th>Center</th>
                <th>East</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th className="ft-item" rowSpan={3}>Setting Out</th>
                <td>Global X</td>
                <td>m</td>
                {SIDES.map((side) => <td key={side}>{show(shownSettingGlobal.x[side], 4)}</td>)}
              </tr>
              <tr>
                <td>Global Y</td>
                <td>m</td>
                {SIDES.map((side) => <td key={side}>{show(shownSettingGlobal.y[side], 4)}</td>)}
              </tr>
              <tr>
                <td>Z</td>
                <td>m</td>
                {SIDES.map((side) => <td key={side}>{show(shownSettingZ[side], 4)}</td>)}
              </tr>
              <tr className="ft-edit">
                <th className="ft-item" rowSpan={3}>Site Adjustment</th>
                <td>X</td>
                <td>mm</td>
                {SIDES.map((side) => <td key={side} />)}
              </tr>
              <tr className="ft-edit">
                <td>Y</td>
                <td>mm</td>
                {SIDES.map((side) => <td key={side}><CorrectionInput key={`${nextId}-siteY-${side}`} disabled={inputsLocked} value={shownSiteY[side]} onValue={(value) => writeDraft({ siteY: { ...shownSiteY, [side]: value } })} /></td>)}
              </tr>
              <tr className="ft-edit">
                <td>Z</td>
                <td>mm</td>
                {SIDES.map((side) => <td key={side}><CorrectionInput key={`${nextId}-siteZ-${side}`} disabled={inputsLocked} value={shownSiteZ[side]} onValue={(value) => writeDraft({ siteZ: { ...shownSiteZ, [side]: value } })} /></td>)}
              </tr>
              <tr className="ft-edit">
                <th className="ft-item">F/T Deflection by WC</th>
                <td>Vertical (Z)</td>
                <td>mm</td>
                {SIDES.map((side) => <td key={side}><CorrectionInput key={`${nextId}-wetZ-${side}`} disabled={inputsLocked} value={shownWetZ[side]} onValue={(value) => writeDraft({ wetConcreteZ: { ...shownWetZ, [side]: value } })} /></td>)}
              </tr>
              <tr className="ft-result">
                <th className="ft-item" rowSpan={3}>F/T Setting Target</th>
                <td>Global X</td>
                <td>m</td>
                {SIDES.map((side) => <td key={side}>{show(shownTargetGlobalX[side], 4)}</td>)}
              </tr>
              <tr className="ft-result">
                <td>Global Y</td>
                <td>m</td>
                {SIDES.map((side) => <td key={side}>{show(shownTargetGlobalY[side], 4)}</td>)}
              </tr>
              <tr className="ft-result">
                <td>Z</td>
                <td>m</td>
                {SIDES.map((side) => <td key={side}>{show(shownTargetZ[side], 4)}</td>)}
              </tr>
            </tbody>
          </table>
          {showEngineeringActions ? (
            <div className="ft-actions">
              <button type="button" className="ft-approve" disabled={!canApproveCasting || !gate.ok || approvalPhase !== "idle"} onClick={() => { setConfirmSurvey(false); setDialog("approve") }}>Approve for Casting</button>
              <button type="button" className="ft-cancel" disabled={!canCancelCasting || !activeApproval || approvalPhase !== "idle"} onClick={() => { setReason(""); setDialog("cancel") }}>Cancel Approval</button>
              {showEngineeringExports ? (
                <button type="button" className="ft-export" disabled={!canExport("ft-casting-pdf") || !activeApproval || approvalPhase !== "idle"} onClick={() => { void exportPdf() }}>{approvalPhase === "exporting" ? "Exporting..." : "Export PDF"}</button>
              ) : null}
            </div>
          ) : null}
          {!locked && !gate.ok && gate.message !== "This F/T setting is already approved for casting." ? <p className="note">{gate.message}</p> : null}
          {gate.ok && gate.missingSurvey ? <p className="note warn">No submitted survey record is available for the existing segment. Approval will ask for confirmation.</p> : null}
          </div>
        </section>
      </div>}
      {selection.notice ? null : <div className="ft-preview">
        <FittedTravellerDrawing
          existingLabel={selfReferenced ? "" : sequence.find((node) => node.id === existingId)?.label || ""}
          nextLabel={nextId ? sequence[nextIndex]?.label || "" : ""}
        />
        <FittedFormSheet
          pier={sheetPier}
          segment={sheetSegment}
          date={formSettingDate(activeApproval?.approvedAt, Boolean(activeApproval))}
          approved={Boolean(activeApproval)}
          existingLabel={selfReferenced ? "" : sequence.find((node) => node.id === existingId)?.label || ""}
          nextLabel={nextId ? sequence[nextIndex]?.label || "" : ""}
          x={sheetX}
          y={sheetY}
          z={sheetZ}
        />
      </div>}
      {dialog ? (
        <div className="ft-dialog" role="dialog" aria-modal="true" aria-labelledby="ft-dialog-title">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (dialog === "approve") void confirmApprove()
              else void confirmCancel()
            }}
          >
            {dialog === "approve" ? (
              <>
                <h2 id="ft-dialog-title">Approve for Casting</h2>
                <p>This locks the saved F/T setting as the casting instruction for:</p>
                <p>Project: {approved.info.projectName || approved.projectId}</p>
                <p>Package: {approved.info.packageName || ""}</p>
                <p>BCM: {labels[groupIndex] || packed.key}</p>
                <p>Next segment joint: {sequence[nextIndex]?.label || nextId}</p>
                {gate.ok && gate.missingSurvey ? (
                  <label className="ft-confirm">
                    <input type="checkbox" checked={confirmSurvey} onChange={(event) => setConfirmSurvey(event.target.checked)} />
                    No submitted survey is available for the existing segment. I confirm approval without that record.
                  </label>
                ) : null}
              </>
            ) : (
              <>
                <h2 id="ft-dialog-title">Cancel Approval</h2>
                <p>Cancellation invalidates the current casting approval. The original values, timestamp, and revision stay in the history and are no longer a valid casting instruction. Apply is required before another approval.</p>
                <label htmlFor="ft-cancel-reason">Cancellation reason</label>
                <textarea id="ft-cancel-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
              </>
            )}
            <div className="ft-actions">
              <button type="submit" className={dialog === "approve" ? "ft-approve" : "ft-cancel"} disabled={approvalPhase !== "idle" || (dialog === "cancel" && !reason.trim()) || (dialog === "approve" && gate.ok && gate.missingSurvey && !confirmSurvey)}>
                {approvalPhase === "approving" ? "Approving..." : approvalPhase === "cancelling" ? "Cancelling..." : dialog === "approve" ? "Approve for Casting" : "Cancel Approval"}
              </button>
              <button type="button" className="ft-export" disabled={approvalPhase !== "idle"} onClick={() => setDialog("")}>Back</button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}
