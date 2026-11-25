// @ts-nocheck
/** Read a DWG in the browser and turn its lines and arcs into intersection points. @mlightcad/libredwg-web is GPL-3.0. A closed-source commercial release that ships this reader needs a separate license review. */

import { openLibreDwg } from "../cad/dwg-adapter"
import { ALIGNMENT_LAYER, alignmentFromSegments, importDxf } from "./dxf"

let reader = null

export function resetDwgReader() {
  reader = null
}

async function libredwg() {
  if (reader) return reader
  reader = await openLibreDwg()
  return reader
}

function arcSegment(center, radius, startAngle, endAngle) {
  const start = (Math.abs(startAngle) > Math.PI * 2 + 0.01 ? startAngle : (startAngle * 180) / Math.PI)
  const end = (Math.abs(endAngle) > Math.PI * 2 + 0.01 ? endAngle : (endAngle * 180) / Math.PI)
  const a0 = (start * Math.PI) / 180
  let sweep = ((end - start) * Math.PI) / 180
  while (sweep <= 1e-12) sweep += Math.PI * 2
  if (sweep > Math.PI * 2 - 1e-8 || !(radius > 0)) return null
  const a = { x: center.x + radius * Math.cos(a0), y: center.y + radius * Math.sin(a0) }
  const a1 = a0 + sweep
  const b = { x: center.x + radius * Math.cos(a1), y: center.y + radius * Math.sin(a1) }
  return { kind: "arc", a, b, center: { x: center.x, y: center.y }, r: radius, a0, sweep }
}

function segmentsFromEntities(entities) {
  const records = []
  for (const entity of entities || []) {
    if (entity.isInPaperSpace) continue
    const layer = entity.layer || "0"
    if (entity.type === "LINE" && entity.startPoint && entity.endPoint) {
      records.push({
        layer,
        seg: {
          kind: "line",
          a: { x: entity.startPoint.x, y: entity.startPoint.y },
          b: { x: entity.endPoint.x, y: entity.endPoint.y },
        },
      })
    } else if (entity.type === "ARC" && entity.center && entity.radius > 0) {
      const seg = arcSegment(entity.center, entity.radius, entity.startAngle, entity.endAngle)
      if (seg) records.push({ layer, seg })
    } else if ((entity.type === "LWPOLYLINE" || entity.type === "POLYLINE2D") && entity.vertices?.length >= 2) {
      const closed = (entity.flag & 1) === 1
      const vertices = entity.vertices
      const count = closed ? vertices.length : vertices.length - 1
      for (let i = 0; i < count; i++) {
        const v = vertices[i]
        const w = vertices[(i + 1) % vertices.length]
        const bulge = v.bulge || 0
        if (Math.abs(bulge) < 1e-12) {
          records.push({ layer, seg: { kind: "line", a: { x: v.x, y: v.y }, b: { x: w.x, y: w.y } } })
        } else {
          const theta = 4 * Math.atan(bulge)
          const dx = w.x - v.x
          const dy = w.y - v.y
          const chord = Math.hypot(dx, dy)
          if (chord < 1e-9) continue
          const r = Math.abs(chord / (2 * Math.sin(theta / 2)))
          const mx = (v.x + w.x) / 2
          const my = (v.y + w.y) / 2
          const lx = -dy / chord
          const ly = dx / chord
          const dist = Math.sqrt(Math.max(r * r - (chord / 2) ** 2, 0))
          const minor = Math.abs(bulge) <= 1
          const sign = Math.sign(bulge) || 1
          const dir = sign * (minor ? 1 : -1)
          const center = { x: mx + lx * dir * dist, y: my + ly * dir * dist }
          const a0 = Math.atan2(v.y - center.y, v.x - center.x)
          records.push({
            layer,
            seg: { kind: "arc", a: { x: v.x, y: v.y }, b: { x: w.x, y: w.y }, center, r, a0, sweep: theta },
          })
        }
      }
    }
  }
  return records
}

function chooseLayer(records) {
  const warnings = []
  const layers = [...new Set(records.map((record) => record.layer))]
  const hasLayer = layers.some((layer: any) => layer.toLowerCase() === ALIGNMENT_LAYER)
  const chosen = hasLayer ? records.filter((record) => record.layer.toLowerCase() === ALIGNMENT_LAYER) : records
  if (!hasLayer && layers.length) {
    warnings.push(`No layer named ${ALIGNMENT_LAYER}. Imported layers: ${layers.slice(0, 8).join(", ")}.`)
  }
  return { segs: chosen.map((record) => record.seg), warnings }
}

export async function importDwg(buffer) {
  let lib
  try {
    lib = await libredwg()
  } catch (error) {
    return { points: [], warnings: [`The DWG reader did not start. ${error?.message || ""}`.trim()] }
  }
  try {
    const dxfBytes = lib.dwg_write_dxf(buffer)
    if (dxfBytes) {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(dxfBytes)
      if (text.includes("SECTION") && !text.includes("\0")) {
        const result = importDxf(text)
        if (result.points.length >= 2) return result
      }
    }
  } catch {
    /* fall through to the entity reader */
  }
  let data
  try {
    data = lib.dwg_read_data(buffer, 0)
    if (!data) return { points: [], warnings: ["This DWG could not be read."] }
    const db = lib.convert(data)
    const records = segmentsFromEntities(db.entities)
    if (!records.length) return { points: [], warnings: ["No lines or arcs were found in the DWG."] }
    const chosen = chooseLayer(records)
    const result = alignmentFromSegments(chosen.segs)
    return { points: result.points, warnings: [...chosen.warnings, ...result.warnings] }
  } catch (error) {
    return { points: [], warnings: [`This DWG could not be read. ${error?.message || ""}`.trim()] }
  } finally {
    if (data) lib.dwg_free(data)
  }
}
