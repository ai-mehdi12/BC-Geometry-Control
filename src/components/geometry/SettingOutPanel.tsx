"use client"

import { useState } from "react"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { fmt, picture, withSettingOutAdjustment, type AppState } from "@/lib/model"
import { approvedAdjustmentMm, approvedCamberByNode, buildSettingOutTable, settingOutExportBlock, settingOutFileName, settingOutReport, type SettingOutTriple } from "@/lib/setting-out"
import { settingOutPdf, settingOutWorkbook } from "@/lib/setting-out-report"
import { NumberCell } from "./NumberCell"

function cell(value: number | null) {
  return value == null ? "" : fmt(value, 4)
}

function tripleCells(point: SettingOutTriple | undefined, ready: boolean) {
  if (!ready || !point) return ["—", "—", "—"]
  return [cell(point.x), cell(point.y), cell(point.z)]
}

type ExportNote = { kind: "ok" | "error"; text: string }

export function SettingOutPanel({
  state,
  approved,
  labels,
  onState,
  onApply,
  onNote,
}: {
  state: AppState
  approved: AppState
  labels: string[]
  onState: (next: AppState) => void
  onApply: () => void
  onNote: (message: string) => void
}) {
  const [mode, setMode] = useState<"global" | "local">("global")
  const [format, setFormat] = useState<"pdf" | "xlsx">("pdf")
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<ExportNote | null>(null)
  const maxGroup = Math.max(0, labels.length - 1)
  const groupIndex = Math.min(state.settingOut?.group || 0, maxGroup)
  const packed = controlLayoutForGroup(approved, groupIndex)
  const approvedView = picture({ ...approved, segment: { ...approved.segment, group: groupIndex } })
  const approvedMm = approvedAdjustmentMm(approved.settingOut, packed.key)
  const draftMm = approvedAdjustmentMm(state.settingOut, packed.key)
  const table = buildSettingOutTable({
    labels: packed.layout.nodes.map((node) => node.label),
    joints: packed.layout.joints,
    ids: packed.ids,
    references: approvedView.group.references,
    geom: packed.geom,
    adjustmentMm: approvedMm,
    approvedCambers: approvedCamberByNode(approved.controlLine?.byGroup?.[packed.key], packed.ids),
  })
  const bcmLabel = labels[groupIndex] || ""
  const [startPier, endPier] = bcmLabel.split(" to ")
  const exportReport = async () => {
    if (exporting) return
    setExportNote(null)
    const block = settingOutExportBlock(draftMm !== approvedMm, mode, table)
    if (block) {
      onNote(block)
      setExportNote({ kind: "error", text: block })
      return
    }
    setExporting(true)
    try {
      const report = settingOutReport({
        projectName: approved.info.projectName || "",
        packageName: approved.info.packageName || "",
        bcmLabel,
        mode,
        adjustmentMm: approvedMm,
        generatedAt: new Date(),
        piers: packed.layout.piers,
        table,
      })
      const filename = settingOutFileName(report.projectName, report.packageName, startPier || "start", endPier || "end", mode, format)
      const bytes = format === "pdf" ? settingOutPdf(report) : await settingOutWorkbook(report)
      const blob = new Blob([bytes], { type: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = filename
      link.click()
      URL.revokeObjectURL(url)
      setExportNote({ kind: "ok", text: "Report exported" })
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "The report could not be exported."
      onNote(message)
      setExportNote({ kind: "error", text: message })
    } finally {
      setExporting(false)
    }
  }
  return (
    <div className="setting-out-page">
      <aside className="setting-out-side">
        <div className="setting-out-fields">
          <label htmlFor="so-project">Project</label>
          <input id="so-project" readOnly value={approved.info.projectName || ""} />
          <label htmlFor="so-package">Package</label>
          <input id="so-package" readOnly value={approved.info.packageName || ""} />
          <label htmlFor="so-group">BCM</label>
          <select id="so-group" value={String(groupIndex)} onChange={(event) => onState({ ...state, settingOut: { ...state.settingOut, group: Number(event.target.value) || 0 } })}>
            {labels.map((label, index) => (
              <option key={index} value={String(index)}>{label}</option>
            ))}
          </select>
          <label htmlFor="so-adjustment">Elevation Adjustment (mm)</label>
          <NumberCell
            id="so-adjustment"
            className="setting-out-adjustment"
            value={draftMm}
            digits={3}
            empty="zero"
            onValue={(adjustmentMm) => onState(withSettingOutAdjustment(state, packed.key, groupIndex, adjustmentMm))}
          />
        </div>
        <div className="apply-bar">
          <button type="button" onClick={onApply}>Apply</button>
          <span className={draftMm !== approvedMm ? "save-state unsaved" : "save-state"}>{draftMm !== approvedMm ? "Unsaved changes" : "Saved"}</span>
        </div>
      </aside>
      <div className="setting-out-divider" />
      <div className="setting-out-main">
        <div className="table-head"><h2>Piers Coordinate</h2></div>
        <div className="table-wrap setting-out piers">
          <table>
            <thead>
              <tr><th className="name">Pier</th><th>X</th><th>Y</th><th>Z</th></tr>
            </thead>
            <tbody>
              {packed.layout.piers.map((pier, index) => (
                <tr key={`${pier.name}-${index}`}>
                  <td className="name">{pier.name}</td>
                  <td className="num">{fmt(pier.x, 4)}</td>
                  <td className="num">{fmt(pier.y, 4)}</td>
                  <td className="num">{fmt(pier.z, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="setting-out-toolbar">
          <div className="setting-out-choice">
            <label><input type="radio" name="so-mode" checked={mode === "local"} onChange={() => setMode("local")} /> Local</label>
            <label><input type="radio" name="so-mode" checked={mode === "global"} onChange={() => setMode("global")} /> Global</label>
          </div>
          <div className="setting-out-choice">
            <label><input type="radio" name="so-format" checked={format === "pdf"} onChange={() => setFormat("pdf")} /> PDF</label>
            <label><input type="radio" name="so-format" checked={format === "xlsx"} onChange={() => setFormat("xlsx")} /> Excel</label>
          </div>
          <button type="button" className="setting-out-export" disabled={exporting} aria-busy={exporting} onClick={() => { void exportReport() }}>
            {exporting ? "Exporting..." : "Export Report"}
          </button>
          {exportNote ? <span className={exportNote.kind === "ok" ? "setting-out-export-note ok" : "setting-out-export-note error"}>{exportNote.text}</span> : null}
        </div>
        <p className="note">The coordinate table uses the approved elevation adjustment for this BCM and the approved camber of each node. Global X and Y match the Segment control points. Local X and Y use each node’s approved First reference. Z is the same in Local and Global, and for Center, East, and West.</p>
        {table.notes.length ? <div className="setting-out-notes">{table.notes.map((note) => <p className="note" key={note}>{note}</p>)}</div> : null}
        <div className="table-head"><h2>{mode === "local" ? "Local Control Points Coordinate" : "Global Control Points Coordinate"}</h2></div>
        <div className="table-wrap setting-out points">
          <table>
            <thead>
              <tr>
                <th className="name" rowSpan={2}>Segment Node Label</th>
                <th className="group" colSpan={3}>Center</th>
                <th className="group" colSpan={3}>East</th>
                <th className="group" colSpan={3}>West</th>
              </tr>
              <tr>
                <th>X</th><th>Y</th><th>Z</th>
                <th>X</th><th>Y</th><th>Z</th>
                <th>X</th><th>Y</th><th>Z</th>
              </tr>
            </thead>
            <tbody>
              {table.nodes.map((node) => {
                const source = mode === "local" ? node.local : node.global
                const ready = mode === "global" || node.localReady
                const values = [source?.center, source?.east, source?.west].flatMap((point) => tripleCells(point, ready))
                return (
                  <tr key={node.id || node.label}>
                    <td className="name">{node.label}</td>
                    {values.map((value, index) => <td className="num" key={index}>{value}</td>)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
