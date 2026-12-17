"use client"

import { useState } from "react"
import { methodBDeflectionReference } from "@/lib/construction-deflection"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { fmt, picture, withSettingOutAdjustment, type AppState } from "@/lib/model"
import { approvedAdjustmentMm, approvedCamberByNode, buildSettingOutTable, settingOutExportBlock, settingOutFileName, settingOutReport, type SettingOutTriple } from "@/lib/setting-out"
import { useAuth } from "@/components/auth/AuthProvider"
import { guardExport } from "@/lib/auth/export-guard"
import { NumberCell } from "./NumberCell"
import { SavedProjectFields, type ProjectSelection } from "./SavedProjectFields"

function cell(value: number | null) {
  return value == null ? "" : fmt(value, 4)
}

function tripleCells(point: SettingOutTriple | undefined, yReady: boolean, localMode: boolean) {
  if (!point) return ["—", "—", "—"]
  if (!yReady && !localMode) return ["—", "—", "—"]
  return [cell(point.x), point.y == null ? "—" : cell(point.y), cell(point.z)]
}

type ExportNote = { kind: "ok" | "error"; text: string }

export function SettingOutPanel({
  state,
  approved,
  labels,
  selection,
  onState,
  onApply,
  onNote,
}: {
  state: AppState
  approved: AppState
  labels: string[]
  selection: ProjectSelection
  onState: (next: AppState) => void
  onApply: () => void
  onNote: (message: string) => void
}) {
  const { showEngineeringActions, showEngineeringExports } = useAuth()
  const [mode, setMode] = useState<"global" | "local">("global")
  const [format, setFormat] = useState<"pdf" | "xlsx">("pdf")
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<ExportNote | null>(null)
  const maxGroup = Math.max(0, labels.length - 1)
  const groupIndex = Math.min(selection.bcmIndex ?? 0, maxGroup)
  const packed = controlLayoutForGroup(approved, groupIndex)
  const approvedView = picture({ ...approved, segment: { ...approved.segment, group: groupIndex } })
  const approvedMm = approvedAdjustmentMm(approved.settingOut, packed.key)
  const draftMm = approvedAdjustmentMm(state.settingOut, packed.key)
  const deflectionRef = methodBDeflectionReference(approved, groupIndex)
  const table = buildSettingOutTable({
    labels: packed.layout.nodes.map((node) => node.label),
    joints: packed.layout.joints,
    ids: packed.ids,
    references: approvedView.group.references,
    geom: packed.geom,
    adjustmentMm: approvedMm,
    approvedCambers: approvedCamberByNode(approved.controlLine?.byGroup?.[packed.key], packed.ids),
    methodLocalX: deflectionRef.localX,
  })
  const bcmLabel = labels[groupIndex] || ""
  const [startPier, endPier] = bcmLabel.split(" to ")
  const pierReferenceLabels = new Set(packed.layout.piers.map((pier) => pier.name))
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
      await guardExport("setting-out-report", async () => {})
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
      const reportModule = await import("@/lib/setting-out-report")
      const bytes = format === "pdf" ? reportModule.settingOutPdf(report) : await reportModule.settingOutWorkbook(report)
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
          <SavedProjectFields idPrefix="so" selection={selection} />
          {selection.notice ? null : (
          <>
          <label htmlFor="so-adjustment">Elevation Adjustment (mm)</label>
          <NumberCell
            id="so-adjustment"
            className="setting-out-adjustment"
            readOnly={!showEngineeringActions}
            value={draftMm}
            digits={3}
            empty="zero"
            onValue={(adjustmentMm) => onState(withSettingOutAdjustment(state, packed.key, groupIndex, adjustmentMm))}
          />
          </>
          )}
        </div>
        {selection.notice || !showEngineeringActions ? null : (
          <div className="apply-bar">
            <button type="button" onClick={onApply}>Apply</button>
            <span className={draftMm !== approvedMm ? "save-state unsaved" : "save-state"}>{draftMm !== approvedMm ? "Unsaved changes" : "Saved"}</span>
          </div>
        )}
      </aside>
      {selection.notice ? <p className="note scope-note">{selection.notice}</p> : <div className="setting-out-divider" />}
      {selection.notice ? null : <div className="setting-out-main">
        <div className="setting-out-coord-block piers-block">
          <div className="setting-out-coord-title">
            <h2>Piers Coordinate</h2>
          </div>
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
        </div>
        <div className="setting-out-toolbar">
          <div className="setting-out-choice">
            <label><input type="radio" name="so-mode" checked={mode === "local"} onChange={() => setMode("local")} /> Local</label>
            <label><input type="radio" name="so-mode" checked={mode === "global"} onChange={() => setMode("global")} /> Global</label>
          </div>
          {showEngineeringExports ? (
            <>
              <div className="setting-out-choice">
                <label><input type="radio" name="so-format" checked={format === "pdf"} onChange={() => setFormat("pdf")} /> PDF</label>
                <label><input type="radio" name="so-format" checked={format === "xlsx"} onChange={() => setFormat("xlsx")} /> Excel</label>
              </div>
              <button type="button" className="setting-out-export" disabled={exporting} aria-busy={exporting} onClick={() => { void exportReport() }}>
                {exporting ? "Exporting..." : "Export Report"}
              </button>
              {exportNote ? <span className={exportNote.kind === "ok" ? "setting-out-export-note ok" : "setting-out-export-note error"}>{exportNote.text}</span> : null}
            </>
          ) : null}
        </div>
        <p className="note">The coordinate table uses the approved elevation adjustment for this BCM and the approved camber of each node. Global X and Y match the Segment control points. Local X is the Method B X (m) from Construction Stage Deflection for each node (Center, East, and West share it). Local Y follows the Segment Reference Node for each row: the reference node&apos;s Center is Y = 0 and +Y is the alignment left normal at that reference (toward East). Dependent nodes keep their lateral offset on curved alignments. Z is the same in Local and Global.</p>
        {table.notes.length ? <div className="setting-out-notes">{table.notes.map((note) => <p className="note" key={note}>{note}</p>)}</div> : null}
        <div className="setting-out-coord-block points-block">
          <div className="setting-out-coord-title">
            <h2>{mode === "local" ? "Local Control Points Coordinate" : "Global Control Points Coordinate"}</h2>
          </div>
          <div className="table-wrap setting-out points">
          <table>
            <thead>
              <tr>
                <th className="name so-label-head" rowSpan={2}>Segment Node Label</th>
                <th className="group so-center" colSpan={3}>Center</th>
                <th className="group so-east" colSpan={3}>East</th>
                <th className="group so-west" colSpan={3}>West</th>
              </tr>
              <tr>
                <th className="so-center">X</th><th className="so-center">Y</th><th className="so-center">Z</th>
                <th className="so-east">X</th><th className="so-east">Y</th><th className="so-east">Z</th>
                <th className="so-west">X</th><th className="so-west">Y</th><th className="so-west">Z</th>
              </tr>
            </thead>
            <tbody>
              {table.nodes.map((node) => {
                const source = mode === "local" ? node.local : node.global
                const values = [source?.center, source?.east, source?.west].flatMap((point) =>
                  tripleCells(point, mode === "global" || node.localReady, mode === "local"),
                )
                const labelClass = pierReferenceLabels.has(node.label) ? "name so-label so-pier-ref" : "name so-label"
                return (
                  <tr key={node.id || node.label}>
                    <td className={labelClass}>{node.label}</td>
                    {values.map((value, index) => <td className="num" key={index}>{value}</td>)}
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </div>
      </div>
      }
    </div>
  )
}
