"use client"

import { useState } from "react"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { ERECTION_ROWS, ERECTION_SIDES, buildErectionSheet, type ErectionNode, type ErectionRowKey, type ErectionSurveyRecord, type ErectionTriple } from "@/lib/erection-sheet"
import { fmt, picture, type AppState } from "@/lib/model"
import { approvedAdjustmentMm, buildSettingOutTable } from "@/lib/setting-out"
import { chosenErectionRecords, erectionRecords } from "@/lib/survey-submission"
import { ErectionErrorGraph } from "./ErectionErrorGraph"

function show(value: number | null, digits: number) {
  return fmt(value, digits)
}

function westCenterEast(value: ErectionTriple, digits: number): [string, string, string] {
  return [show(value.west, digits), show(value.center, digits), show(value.east, digits)]
}

function pointText(node: ErectionNode, key: ErectionRowKey): [string, string, string] {
  if (key === "theoretical") return westCenterEast(node.theoreticalZ, 4)
  if (key === "targetZ") return westCenterEast(node.targetZ, 4)
  if (key === "targetY") return westCenterEast(node.targetY, 4)
  if (key === "surveyZ") return westCenterEast(node.surveyZ, 4)
  if (key === "surveyY") return westCenterEast(node.surveyY, 4)
  if (key === "errorZ") return westCenterEast(node.errorZ, 3)
  return westCenterEast(node.errorY, 3)
}

function nodeText(node: ErectionNode, key: ErectionRowKey) {
  if (key === "station") return show(node.stationX, 3)
  if (key === "controlLine") return show(node.controlLineMm, 3)
  if (key === "temperature") return show(node.temperatureC, 1)
  if (key === "stage") return node.stageName
  return node.surveyedOn
}

function recordsFor(records: ErectionSurveyRecord[], nodeId: string) {
  return records.filter((record) => record.nodeId === nodeId)
}

function submittedStamp(recordId: string | undefined) {
  const match = String(recordId || "").match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  return match ? match[0] : ""
}

function choiceLabel(record: ErectionSurveyRecord, list: ErectionSurveyRecord[]) {
  const name = record.stageName || "Submitted survey"
  const sameName = list.filter((item) => (item.stageName || "Submitted survey") === name)
  if (sameName.length < 2) return name
  const date = record.surveyedOn.trim()
  const sameDate = sameName.filter((item) => item.surveyedOn.trim() === date)
  if (date && sameDate.length < 2) return `${name} (${date})`
  const time = submittedStamp(record.recordId).slice(11, 19)
  const sameTime = sameDate.filter((item) => submittedStamp(item.recordId).slice(11, 19) === time)
  if (time && sameTime.length < 2) return date ? `${name} (${date} ${time})` : `${name} (${time})`
  return record.recordId ? `${name} (${record.recordId})` : name
}

export function ErectionSheetPanel({
  state,
  approved,
  labels,
  onState,
}: {
  state: AppState
  approved: AppState
  labels: string[]
  onState: (next: AppState) => void
}) {
  const maxGroup = Math.max(0, labels.length - 1)
  const groupIndex = Math.min(state.settingOut?.group || 0, maxGroup)
  const packed = controlLayoutForGroup(approved, groupIndex)
  const approvedView = picture({ ...approved, segment: { ...approved.segment, group: groupIndex } })
  const settingOut = buildSettingOutTable({
    labels: packed.layout.nodes.map((node) => node.label),
    joints: packed.layout.joints,
    ids: packed.ids,
    references: approvedView.group.references,
    geom: packed.geom,
    adjustmentMm: approvedAdjustmentMm(approved.settingOut, packed.key),
  })
  const records = erectionRecords(approved.surveys, packed.key)
  const [shownId, setShownId] = useState<Record<string, string>>({})
  const sheet = buildErectionSheet({
    ids: packed.ids,
    labels: packed.layout.nodes.map((node) => node.label),
    stationX: packed.layout.localX,
    settingOut,
    surveys: chosenErectionRecords(records, shownId),
  })
  const projectName = approved.info.projectName || ""
  const packageName = approved.info.packageName || ""
  const bcmLabel = labels[groupIndex] || ""
  const stageChoice = (node: ErectionNode) => {
    const choices = recordsFor(records, node.id)
    if (choices.length < 2) return node.stageName
    const latest = choices[choices.length - 1]?.recordId || ""
    return (
      <select
        className="erection-stage"
        aria-label={`Submitted survey for ${node.label}`}
        value={shownId[node.id] || latest}
        onChange={(event) => setShownId((current) => ({ ...current, [node.id]: event.target.value }))}
      >
        {choices.map((record) => (
          <option key={record.recordId || record.stageId} value={record.recordId}>{choiceLabel(record, choices)}</option>
        ))}
      </select>
    )
  }
  return (
    <div className="erection-page">
      <aside className="erection-side">
        <div className="erection-fields">
          <label htmlFor="er-project">Project</label>
          <input id="er-project" readOnly value={projectName} />
          <label htmlFor="er-package">Package</label>
          <input id="er-package" readOnly value={packageName} />
          <label htmlFor="er-group">BCM</label>
          <select id="er-group" value={String(groupIndex)} onChange={(event) => onState({ ...state, settingOut: { ...state.settingOut, group: Number(event.target.value) || 0 } })}>
            {labels.map((label, index) => (
              <option key={index} value={String(index)}>{label}</option>
            ))}
          </select>
        </div>
      </aside>
      <div className="erection-divider" />
      <div className="erection-main">
        <div className="table-head">
          <h2>Geometry Control Sheet — Erection Control and Survey History</h2>
        </div>
        <p className="note">Project: {projectName || "—"} · Package: {packageName || "—"} · BCM: {bcmLabel || "—"}</p>
        <p className="note">Station and theoretical elevation stay visible from the approved geometry. Control line, target elevation, survey, erection error, temperature, survey date, and construction stage appear after Submit Survey. Each segment shows its one saved survey record.</p>
        <div className="table-wrap erection-grid">
          <table className="erection-table">
            <thead>
              <tr>
                <th className="sticky-item" rowSpan={2}>Item</th>
                <th className="sticky-desc" rowSpan={2}>Description</th>
                <th className="sticky-unit" rowSpan={2}>Unit</th>
                {sheet.nodes.map((node) => (
                  <th key={node.id || node.label} className="group" colSpan={3}>{node.label}</th>
                ))}
              </tr>
              <tr>
                {sheet.nodes.map((node) => (
                  ERECTION_SIDES.map((side) => (
                    <th key={`${node.id}-${side}`} className="side">{side}</th>
                  ))
                ))}
              </tr>
            </thead>
            <tbody>
              {ERECTION_ROWS.map((row) => (
                <tr key={row.key} className={`erection-${row.shade}`}>
                  {row.itemRows > 0 ? <th className="sticky-item" rowSpan={row.itemRows}>{row.item}</th> : null}
                  <th className="sticky-desc">{row.description}</th>
                  <td className="sticky-unit">{row.unit}</td>
                  {row.span === "node"
                    ? sheet.nodes.map((node) => (
                      <td key={`${node.id}-${row.key}`} className="num span" colSpan={3}>
                        {row.key === "stage" ? stageChoice(node) : nodeText(node, row.key)}
                      </td>
                    ))
                    : sheet.nodes.map((node) => pointText(node, row.key).map((value, side) => (
                      <td key={`${node.id}-${row.key}-${side}`} className="num">{value}</td>
                    )))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="erection-graphs">
          <ErectionErrorGraph
            title="Vertical Erection Error (mm)"
            yLabel="Vertical Error (mm)"
            errorLabel="Vertical Error"
            labels={sheet.nodes.map((node) => node.label)}
            stationX={sheet.nodes.map((node) => node.stationX)}
            centerErrors={sheet.nodes.map((node) => node.errorZ.center)}
            stageNames={sheet.nodes.map((node) => node.stageName)}
            surveyedOn={sheet.nodes.map((node) => node.surveyedOn)}
            piers={packed.layout.piers}
            direction={packed.layout.direction}
            bcmLength={packed.layout.bcmLength}
          />
          <ErectionErrorGraph
            title="Lateral Erection Error (mm)"
            yLabel="Lateral Error (mm)"
            errorLabel="Lateral Error"
            labels={sheet.nodes.map((node) => node.label)}
            stationX={sheet.nodes.map((node) => node.stationX)}
            centerErrors={sheet.nodes.map((node) => node.errorY.center)}
            stageNames={sheet.nodes.map((node) => node.stageName)}
            surveyedOn={sheet.nodes.map((node) => node.surveyedOn)}
            piers={packed.layout.piers}
            direction={packed.layout.direction}
            bcmLength={packed.layout.bcmLength}
          />
        </div>
      </div>
    </div>
  )
}
