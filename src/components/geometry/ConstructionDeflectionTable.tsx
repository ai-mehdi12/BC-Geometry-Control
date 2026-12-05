"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { fmt } from "@/lib/model"
import {
  ROW_NODES,
  ROW_THEORETICAL,
  ROW_X,
  type DeflectionGroupData,
  formatDeflectionMm,
  formatTheoreticalElevationM,
  parseClipboardGrid,
  readDeflectionMm,
  readInteger,
} from "@/lib/construction-deflection"

type CellAddress = { row: number; col: number }

type Props = {
  readOnly?: boolean
  labels: string[]
  localX: number[]
  theoreticalElevations: (number | null)[]
  group: DeflectionGroupData
  onChange: (group: DeflectionGroupData) => void
}

function emptyStage(name = ""): DeflectionGroupData["stages"][number] {
  return { name, deflections: [] }
}

function ensureStageLengths(group: DeflectionGroupData, columnCount: number): DeflectionGroupData {
  const nodes =
    group.nodes.length === columnCount
      ? group.nodes
      : group.nodes.slice(0, columnCount).concat(
          Array.from({ length: Math.max(0, columnCount - group.nodes.length) }, () => ({
            label: "",
            nodeNumber: null,
          })),
        )
  const stages = group.stages.map((stage) => {
    const deflections = stage.deflections.slice(0, columnCount)
    while (deflections.length < columnCount) deflections.push(null)
    return { name: stage.name, deflections }
  })
  return { nodes, stages }
}

function syncLabels(group: DeflectionGroupData, labels: string[]): DeflectionGroupData {
  const base = ensureStageLengths(group, labels.length)
  const nodes = labels.map((label) => {
    const oldIndex = base.nodes.findIndex((node) => node.label === label)
    const found = oldIndex >= 0 ? base.nodes[oldIndex] : undefined
    return {
      ...(found?.id ? { id: found.id } : {}),
      label,
      nodeNumber: found?.nodeNumber ?? null,
    }
  })
  const stages = base.stages.map((stage) => {
    const deflections = labels.map((label) => {
      const oldIndex = base.nodes.findIndex((node) => node.label === label)
      return oldIndex >= 0 ? (stage.deflections[oldIndex] ?? null) : null
    })
    return { name: stage.name, deflections }
  })
  return { nodes, stages }
}

export function ConstructionDeflectionTable({ readOnly = false, labels, localX, theoreticalElevations, group, onChange }: Props) {
  const tableRef = useRef<HTMLTableElement>(null)
  const data = syncLabels(group, labels)
  const [focus, setFocus] = useState<CellAddress | null>(null)
  const [rangeEnd, setRangeEnd] = useState<CellAddress | null>(null)
  const [draftText, setDraftText] = useState<Record<string, string>>({})
  const columnCount = labels.length
  const elevations =
    theoreticalElevations.length === columnCount
      ? theoreticalElevations
      : labels.map((_, index) => theoreticalElevations[index] ?? null)

  const keyFor = (row: number, col: number) => `${row},${col}`

  const focusInput = useCallback((row: number, col: number) => {
    if (row === ROW_X || row === ROW_THEORETICAL) return
    const input = tableRef.current?.querySelector<HTMLInputElement>(`input[data-row="${row}"][data-col="${col}"]`)
    input?.focus()
    input?.select()
  }, [])

  useEffect(() => {
    if (focus) focusInput(focus.row, focus.col)
  }, [focus, focusInput, data.stages.length, columnCount])

  const pushGroup = (next: DeflectionGroupData) => {
    onChange(syncLabels(next, labels))
  }

  const cellText = (row: number, col: number, raw: string) => {
    const key = keyFor(row, col)
    if (document.activeElement === tableRef.current?.querySelector(`input[data-row="${row}"][data-col="${col}"]`)) {
      return draftText[key] ?? raw
    }
    return raw
  }

  const setCellValue = (row: number, col: number, text: string) => {
    if (readOnly) return
    if (row === ROW_X || row === ROW_THEORETICAL) return
    const next = ensureStageLengths(structuredClone(data), columnCount)
    if (row === ROW_NODES) {
      const parsed = readInteger(text)
      if (parsed === undefined) return
      if (col >= 0 && col < next.nodes.length) next.nodes[col].nodeNumber = parsed
    } else if (row >= 0 && row < next.stages.length) {
      if (col === -1) {
        next.stages[row].name = text
      } else if (col >= 0 && col < columnCount) {
        const parsed = readDeflectionMm(text)
        if (parsed === undefined) return
        next.stages[row].deflections[col] = parsed
      }
    }
    pushGroup(next)
  }

  const applyPaste = (start: CellAddress, grid: string[][]) => {
    if (readOnly) return
    if (!grid.length || start.row === ROW_X || start.row === ROW_THEORETICAL) return
    const next = ensureStageLengths(structuredClone(data), columnCount)
    const startRow = start.row
    const startCol = start.col
    for (let r = 0; r < grid.length; r++) {
      const targetRow = startRow + r
      if (targetRow === ROW_X || targetRow === ROW_THEORETICAL) continue
      if (targetRow === ROW_NODES) {
        for (let c = 0; c < grid[r].length; c++) {
          const targetCol = startCol + c
          if (targetCol < 0 || targetCol >= columnCount) continue
          const parsed = readInteger(grid[r][c])
          if (parsed === undefined) continue
          next.nodes[targetCol].nodeNumber = parsed
        }
        continue
      }
      while (targetRow >= next.stages.length) {
        next.stages.push(emptyStage())
        next.stages[next.stages.length - 1].deflections = Array.from({ length: columnCount }, () => null)
      }
      for (let c = 0; c < grid[r].length; c++) {
        const targetCol = startCol + c
        if (targetCol === -1) {
          next.stages[targetRow].name = grid[r][c]
        } else if (targetCol >= 0 && targetCol < columnCount) {
          const parsed = readDeflectionMm(grid[r][c])
          if (parsed === undefined) continue
          next.stages[targetRow].deflections[targetCol] = parsed
        }
      }
    }
    pushGroup(next)
  }

  const onPaste = (event: React.ClipboardEvent, row: number, col: number) => {
    if (readOnly) {
      event.preventDefault()
      return
    }
    if (row === ROW_X || row === ROW_THEORETICAL) {
      event.preventDefault()
      return
    }
    const text = event.clipboardData.getData("text/plain")
    const grid = parseClipboardGrid(text)
    if (grid.length === 0) return
    if (grid.length === 1 && grid[0].length <= 1) return
    event.preventDefault()
    applyPaste({ row, col }, grid)
  }

  const cellValueForCopy = (row: number, col: number) => {
    if (row === ROW_X) {
      if (col < 0) return "X (m)"
      return fmt(localX[col], 3)
    }
    if (row === ROW_THEORETICAL) {
      if (col < 0) return "Theoretical Elevation (m)"
      return formatTheoreticalElevationM(elevations[col])
    }
    if (row === ROW_NODES) {
      if (col < 0) return "Node number"
      const value = data.nodes[col]?.nodeNumber
      return value == null ? "" : String(value)
    }
    if (row < 0 || row >= data.stages.length) return ""
    const stage = data.stages[row]
    if (col === -1) return stage.name
    return formatDeflectionMm(stage.deflections[col] ?? null)
  }

  const onCopy = (event: React.ClipboardEvent) => {
    if (!focus) return
    const end = rangeEnd ?? focus
    const rowStart = Math.min(focus.row, end.row)
    const rowEnd = Math.max(focus.row, end.row)
    const colStart = Math.min(focus.col, end.col)
    const colEnd = Math.max(focus.col, end.col)
    const lines: string[] = []
    for (let row = rowStart; row <= rowEnd; row++) {
      const cells: string[] = []
      for (let col = colStart; col <= colEnd; col++) {
        cells.push(cellValueForCopy(row, col))
      }
      lines.push(cells.join("\t"))
    }
    event.preventDefault()
    void navigator.clipboard.writeText(lines.join("\n"))
    event.stopPropagation()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    const move = (nextRow: number, nextCol: number) => {
      if (nextRow === ROW_THEORETICAL) return
      event.preventDefault()
      setFocus({ row: nextRow, col: nextCol })
    }
    if (event.key === "Enter") {
      if (row === ROW_NODES) move(ROW_NODES, Math.min(col + 1, columnCount - 1))
      else if (col === -1) move(row, 0)
      else if (col < columnCount - 1) move(row, col + 1)
      else move(Math.min(row + 1, data.stages.length - 1), -1)
      return
    }
    if (event.key === "Tab") {
      event.preventDefault()
      if (event.shiftKey) {
        if (col > (row === ROW_NODES ? 0 : -1)) move(row, col - 1)
        else if (row > 0) move(row - 1, columnCount - 1)
        else if (row === 0) move(ROW_NODES, columnCount - 1)
      } else if (row === ROW_NODES && col < columnCount - 1) move(ROW_NODES, col + 1)
      else if (row === ROW_NODES) move(data.stages.length ? 0 : ROW_NODES, -1)
      else if (col < columnCount - 1) move(row, col + 1)
      else if (row < data.stages.length - 1) move(row + 1, -1)
      else move(ROW_NODES, 0)
    }
    const arrowMap: Record<string, [number, number]> = {
      ArrowUp: [row === ROW_NODES ? ROW_NODES : row - 1, col],
      ArrowDown: [row === ROW_NODES ? (data.stages.length ? 0 : ROW_NODES) : row + 1, col],
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
    }
    const delta = arrowMap[event.key]
    if (delta) {
      const [nextRow, nextCol] = delta
      if (
        nextRow >= ROW_NODES &&
        nextCol >= -1 &&
        (nextRow !== ROW_NODES || nextCol >= 0) &&
        (nextCol < columnCount || nextCol === -1)
      ) {
        if (nextRow < data.stages.length || nextRow === ROW_NODES) {
          const target = { row: nextRow, col: nextCol < -1 ? -1 : nextCol }
          if (event.shiftKey) {
            event.preventDefault()
            setRangeEnd(target)
            setFocus(target)
          } else {
            setRangeEnd(null)
            move(target.row, target.col)
          }
        }
      }
    }
  }

  const addStage = () => {
    const next = ensureStageLengths(structuredClone(data), columnCount)
    next.stages.push({
      name: `Stage ${next.stages.length + 1}`,
      deflections: Array.from({ length: columnCount }, () => null),
    })
    pushGroup(next)
    setFocus({ row: next.stages.length - 1, col: -1 })
  }

  const removeStage = () => {
    if (!data.stages.length) return
    const selected = focus && focus.row >= 0 ? focus.row : data.stages.length - 1
    const next = ensureStageLengths(structuredClone(data), columnCount)
    next.stages.splice(selected, 1)
    pushGroup(next)
    setFocus({ row: Math.min(selected, next.stages.length - 1), col: -1 })
  }

  const renderInput = (
    row: number,
    col: number,
    value: string,
    className: string,
    inputMode?: "text" | "decimal" | "numeric",
    textAlign: "left" | "right" = "right",
  ) => {
    const key = keyFor(row, col)
    if (readOnly) {
      return (
        <span className={`${className} deflection-readonly`} style={{ textAlign, display: "block" }}>
          {cellText(row, col, value)}
        </span>
      )
    }
    return (
      <input
        data-row={row}
        data-col={col}
        className={className}
        style={{ textAlign }}
        inputMode={inputMode}
        readOnly={readOnly}
        value={cellText(row, col, value)}
        onFocus={() => {
          const address = { row, col }
          setFocus(address)
          setRangeEnd(null)
          setDraftText((prev) => ({ ...prev, [key]: value }))
        }}
        onChange={(event) => {
          const text = event.target.value
          setDraftText((prev) => ({ ...prev, [key]: text }))
          setCellValue(row, col, text)
        }}
        onBlur={() => {
          setDraftText((prev) => {
            const copy = { ...prev }
            delete copy[key]
            return copy
          })
        }}
        onPaste={(event) => onPaste(event, row, col)}
        onCopy={onCopy}
        onKeyDown={(event) => handleKeyDown(event, row, col)}
      />
    )
  }

  return (
    <div className="deflection-table-shell construction-deflection-table">
      <div className="deflection-table-title">
        <h2>Construction stage deflections (mm)</h2>
        {!readOnly ? (
          <>
            <button type="button" className="defl-add" onClick={addStage}>
              Add stage
            </button>
            <button type="button" className="defl-delete" onClick={removeStage}>
              Delete stage
            </button>
          </>
        ) : null}
      </div>
      <div className="table-wrap deflection-grid">
        <table ref={tableRef} className="deflection-table">
          <thead>
            <tr className="deflection-hdr-1">
              <th className="name sticky-col">Segment label</th>
              {labels.map((label) => (
                <th key={label} className="segment-head">
                  {label}
                </th>
              ))}
            </tr>
            <tr className="x-row deflection-hdr-2">
              <th className="name sticky-col">X (m)</th>
              {labels.map((label, index) => (
                <td key={`${label}-x`} className="num theoretical-cell">
                  {fmt(localX[index], 3)}
                </td>
              ))}
            </tr>
            <tr className="theoretical-row deflection-hdr-3">
              <th className="name sticky-col">Theoretical Elevation (m)</th>
              {labels.map((label, index) => (
                <td key={`${label}-theoretical`} className="num theoretical-cell">
                  {formatTheoreticalElevationM(elevations[index])}
                </td>
              ))}
            </tr>
            <tr className="node-row deflection-hdr-4">
              <th className="name sticky-col">Node number</th>
              {labels.map((label, index) => (
                <td key={`${label}-node`}>
                  {renderInput(
                    ROW_NODES,
                    index,
                    data.nodes[index]?.nodeNumber == null ? "" : String(data.nodes[index].nodeNumber),
                    "node-cell",
                    "numeric",
                  )}
                </td>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.stages.map((stage, rowIndex) => (
              <tr key={rowIndex}>
                <td className="name sticky-col">
                  {renderInput(rowIndex, -1, stage.name, "stage-name", "text", "left")}
                </td>
                {labels.map((label, colIndex) => (
                  <td key={`${rowIndex}-${label}`}>
                    {renderInput(
                      rowIndex,
                      colIndex,
                      formatDeflectionMm(stage.deflections[colIndex] ?? null),
                      "deflection-cell",
                      "decimal",
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        X (m) and Theoretical Elevation (m) come from the approved Method B node positions. Deflections are in millimeters. Paste tab-separated blocks from Excel into node or stage cells. Blank cells stay empty.
      </p>
    </div>
  )
}
