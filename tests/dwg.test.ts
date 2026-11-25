import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { setDwgEngineFactory } from "../src/lib/cad/dwg-adapter"
import { importDxf } from "../src/lib/geometry/dxf"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { importDwg, resetDwgReader } from "../src/lib/geometry/dwg"

const here = path.dirname(fileURLToPath(import.meta.url))
const fixtures = path.join(here, "fixtures")
const wasmDir = path.resolve(here, "../node_modules/@mlightcad/libredwg-web/wasm")

function geoconEntities(text: string) {
  const rows = text.split(/\r?\n/)
  let line = 0
  let arc = 0
  for (let i = 0; i < rows.length - 1; i++) {
    if (rows[i].trim() !== "0") continue
    const kind = rows[i + 1].trim()
    if (kind !== "LINE" && kind !== "ARC") continue
    let layer = ""
    for (let j = i + 2; j < rows.length - 1; j += 2) {
      if (rows[j].trim() === "0") break
      if (rows[j].trim() === "8") layer = rows[j + 1].trim()
    }
    if (layer.toLowerCase() !== "geocon") continue
    if (kind === "LINE") line += 1
    else arc += 1
  }
  return { line, arc }
}

test("P1170 DWG matches its DXF alignment", { timeout: 180000 }, async () => {
  const moduleUrl = pathToFileURL(path.resolve(here, "../node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js")).href
  const { LibreDwg } = await import(moduleUrl)
  const lib = await LibreDwg.create(wasmDir)
  setDwgEngineFactory(async () => lib)
  resetDwgReader()
  const dxfText = readFileSync(path.join(fixtures, "P1170toP1218.dxf"), "utf8")
  const dwg = readFileSync(path.join(fixtures, "P1170toP1218.dwg"))
  const buffer = dwg.buffer.slice(dwg.byteOffset, dwg.byteOffset + dwg.byteLength)
  const dxf = importDxf(dxfText)
  const fromDwg = await importDwg(buffer)
  assert.equal(dxf.points.length, 379)
  assert.equal(fromDwg.points.length, dxf.points.length)
  assert.deepEqual(fromDwg.warnings, [])
  for (let i = 0; i < dxf.points.length; i++) {
    const a = dxf.points[i]
    const b = fromDwg.points[i]
    assert.ok(Math.abs(b.x - a.x) < 1e-6)
    assert.ok(Math.abs(b.y - a.y) < 1e-6)
    assert.ok(Math.abs((b.r || 0) - (a.r || 0)) < 1e-6)
    assert.ok(Math.abs((b.cx || 0) - (a.cx || 0)) < 1e-6)
    assert.ok(Math.abs((b.cy || 0) - (a.cy || 0)) < 1e-6)
    assert.ok(Math.abs((b.sweep || 0) - (a.sweep || 0)) < 1e-8)
  }
  assert.equal(fromDwg.points[0].x.toFixed(4), "515846.8555")
  assert.equal(fromDwg.points[0].y.toFixed(4), "1573374.1383")
  const dxfGeom = buildAlignment(dxf.points)
  const dwgGeom = buildAlignment(fromDwg.points)
  assert.ok(Math.abs(dwgGeom.length - dxfGeom.length) < 1e-6)
  const written = lib.dwg_write_dxf(buffer)
  assert.ok(written)
  const writtenText = new TextDecoder("utf-8", { fatal: false }).decode(written)
  assert.deepEqual(geoconEntities(writtenText), geoconEntities(dxfText))

  const rejected = await importDwg(new Uint8Array([0, 1, 2, 3]).buffer)
  assert.equal(rejected.points.length, 0)
  assert.ok(rejected.warnings.length > 0)
})
