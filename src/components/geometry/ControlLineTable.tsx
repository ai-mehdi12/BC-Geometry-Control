"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { pasteCamberRow } from "@/lib/control-line"
import { formatDeflectionMm, formatTheoreticalElevationM, parseClipboardGrid, readDeflectionMm } from "@/lib/construction-deflection"
import { fmt } from "@/lib/model"

type Props = {
  readOnly?: boolean
  labels: string[]
  ids: string[]
  localX: number[]
  elevations: (number | null)[]
  cambers: (number | null)[]
  nodeNumbers: (number | null)[]
  stages: { name: string; controlLines: (number | null)[] }[]
  onCamber: (cambers: (number | null)[]) => void
}

export function ControlLineTable({ readOnly = false, labels, ids, localX, elevations, cambers, nodeNumbers, stages, onCamber }: Props) {
  const tableRef = useRef<HTMLTableElement>(null)
  const [focus, setFocus] = useState<number | null>(null)
  const [rangeEnd, setRangeEnd] = useState<number | null>(null)
  const [draftText, setDraftText] = useState<Record<number, string>>({})
  const [surveyStageByNode, setSurveyStageByNode] = useState<Record<string, string>>({})
  const columnCount = labels.length
  const stageNames = stages.map((stage) => stage.name.trim() || "Stage")

  const focusInput = useCallback((col: number) => {
    const input = tableRef.current?.querySelector<HTMLInputElement>(`input[data-col="${col}"]`)
    input?.focus()
    input?.select()
  }, [])

  useEffect(() => {
    if (focus != null) focusInput(focus)
  }, [focus, focusInput, columnCount])

  const textAt = (col: number) => {
    const value = cambers[col]
    return formatDeflectionMm(value ?? null)
  }

  const cellText = (col: number) => {
    if (document.activeElement === tableRef.current?.querySelector(`input[data-col="${col}"]`)) {
      return draftText[col] ?? textAt(col)
    }
    return textAt(col)
  }

  const writeCamber = (col: number, text: string) => {
    if (readOnly) return
    const parsed = readDeflectionMm(text)
    if (parsed === undefined) return
    const next = cambers.slice()
    while (next.length < columnCount) next.push(null)
    next[col] = parsed
    onCamber(next.slice(0, columnCount))
  }

  const applyPaste = (startCol: number, grid: string[][]) => {
    const row = grid[0] || []
    const cells = row.map((cell) => readDeflectionMm(cell))
    onCamber(pasteCamberRow(cambers.length === columnCount ? cambers : labels.map((_, index) => cambers[index] ?? null), startCol, cells))
  }

  const onPaste = (event: React.ClipboardEvent, col: number) => {
    if (readOnly) {
      event.preventDefault()
      return
    }
    const text = event.clipboardData.getData("text/plain")
    const grid = parseClipboardGrid(text)
    if (!grid.length) return
    if (grid.length === 1 && grid[0].length <= 1) return
    event.preventDefault()
    applyPaste(col, grid)
  }

  const onCopy = (event: React.ClipboardEvent) => {
    if (focus == null) return
    const end = rangeEnd ?? focus
    const start = Math.min(focus, end)
    const last = Math.max(focus, end)
    const cells: string[] = []
    for (let col = start; col <= last; col++) cells.push(textAt(col))
    event.preventDefault()
    void navigator.clipboard.writeText(cells.join("\t"))
  }

  const move = (col: number) => {
    if (col < 0 || col >= columnCount) return
    setRangeEnd(null)
    setFocus(col)
  }

  return (
    <div className="deflection-table-shell control-line-table">
      <div className="deflection-table-title">
        <h2>Control line (mm)</h2>
      </div>
      <div className="table-wrap deflection-grid">
        <table ref={tableRef} className="deflection-table">
          <thead>
            <tr className="deflection-hdr-1">
              <th className="name sticky-col">Segment Label</th>
              {labels.map((label, index) => (
                <th key={ids[index] || label} className="segment-head">
                  {label}
                </th>
              ))}
            </tr>
            <tr className="survey-stage-row">
              <th className="name sticky-col">Survey Stage selection</th>
              {labels.map((label, index) => {
                const nodeId = ids[index] || label
                const selected = stageNames.includes(surveyStageByNode[nodeId] || "") ? surveyStageByNode[nodeId] : ""
                return (
                  <td key={`${nodeId}-survey-stage`}>
                    <select
                      className="survey-stage-select"
                      aria-label={`Survey stage for ${label}`}
                      title={selected || "Select stage"}
                      value={selected}
                      disabled={readOnly || stageNames.length === 0}
                      onChange={(event) => {
                        const value = event.target.value
                        setSurveyStageByNode((prev) => ({ ...prev, [nodeId]: value }))
                      }}
                    >
                      <option value="">{stageNames.length ? "Select stage" : "No stages"}</option>
                      {stageNames.map((name, stageIndex) => (
                        <option key={`${name}-${stageIndex}`} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </td>
                )
              })}
            </tr>
            <tr className="x-row deflection-hdr-2">
              <th className="name sticky-col">X (m)</th>
              {labels.map((label, index) => (
                <td key={`${ids[index]}-x`} className="num theoretical-cell">
                  {fmt(localX[index], 3)}
                </td>
              ))}
            </tr>
            <tr className="theoretical-row deflection-hdr-3">
              <th className="name sticky-col">Theoretical Elevation (m)</th>
              {labels.map((label, index) => (
                <td key={`${ids[index]}-z`} className="num theoretical-cell">
                  {formatTheoreticalElevationM(elevations[index])}
                </td>
              ))}
            </tr>
            <tr className="camber-row deflection-hdr-4">
              <th className="name sticky-col">Camber (mm)</th>
              {labels.map((label, index) => (
                <td key={`${ids[index]}-camber`}>
                  {readOnly ? (
                    <span className="deflection-cell deflection-readonly">{cellText(index)}</span>
                  ) : (
                  <input
                    data-col={index}
                    className="deflection-cell"
                    inputMode="decimal"
                    value={cellText(index)}
                    onFocus={() => {
                      setFocus(index)
                      setRangeEnd(null)
                      setDraftText((prev) => ({ ...prev, [index]: textAt(index) }))
                    }}
                    onChange={(event) => {
                      const text = event.target.value
                      setDraftText((prev) => ({ ...prev, [index]: text }))
                      writeCamber(index, text)
                    }}
                    onBlur={() => {
                      setDraftText((prev) => {
                        const copy = { ...prev }
                        delete copy[index]
                        return copy
                      })
                    }}
                    onPaste={(event) => onPaste(event, index)}
                    onCopy={onCopy}
                    onKeyDown={(event) => {
                      if (event.key === "Tab") {
                        event.preventDefault()
                        move(event.shiftKey ? index - 1 : index + 1)
                        return
                      }
                      if (event.shiftKey && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
                        event.preventDefault()
                        const next = event.key === "ArrowRight" ? index + 1 : index - 1
                        if (next >= 0 && next < columnCount) {
                          setFocus(index)
                          setRangeEnd(next)
                        }
                        return
                      }
                      if (event.key === "Enter" || event.key === "ArrowRight") {
                        event.preventDefault()
                        move(index + 1)
                      } else if (event.key === "ArrowLeft") {
                        event.preventDefault()
                        move(index - 1)
                      }
                    }}
                  />
                  )}
                </td>
              ))}
            </tr>
            <tr className="node-row deflection-hdr-5">
              <th className="name sticky-col">Node Number</th>
              {labels.map((label, index) => (
                <td key={`${ids[index]}-node`} className="num theoretical-cell">
                  {nodeNumbers[index] == null ? "" : String(nodeNumbers[index])}
                </td>
              ))}
            </tr>
          </thead>
          <tbody>
            {stages.map((stage, rowIndex) => (
              <tr key={`${stage.name}-${rowIndex}`}>
                <th className="name sticky-col">{stage.name.trim() || "Stage"}</th>
                {labels.map((label, index) => (
                  <td key={`${ids[index]}-${stage.name}`} className="num theoretical-cell">
                    {formatDeflectionMm(stage.controlLines[index] ?? null)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Camber is in millimeters and is the only numeric row you can edit. Survey Stage selection is chosen per segment on this table only. Control Line = Deflection + Camber. Paste a tab-separated camber row from Excel. Blank camber cells stay blank. X, elevation, node numbers, and control lines are read-only.
      </p>
    </div>
  )
}
