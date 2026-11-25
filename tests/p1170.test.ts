import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { buildAlignment } from "../src/lib/geometry/horizontal"
import { layoutSpans } from "../src/lib/geometry/span"
import { buildProfile } from "../src/lib/geometry/vertical"

type ExpectedPier = {
  name: string
  span: number
  km: number
  station: number
  x: number
  y: number
  level: number
}

test("P1170 coordinates match verified reference dataset", async () => {
  const project = JSON.parse(await readFile(new URL("./fixtures/project.json", import.meta.url), "utf8"))
  const expected = JSON.parse(await readFile(new URL("./fixtures/p1170-piers-expected.json", import.meta.url), "utf8")) as ExpectedPier[]
  const geom = buildAlignment(project.horizontal)
  const profile = buildProfile(project.vertical)
  const laid = layoutSpans({ ...project.span, geom, profile })

  assert.equal(laid.piers.length, expected.length)
  for (let i = 0; i < expected.length; i++) {
    const ref = expected[i]
    const pier = laid.piers[i]
    assert.equal(pier.name, ref.name)
    assert.equal(pier.station, ref.station)
    assert.equal(pier.km, ref.km)
    assert.equal(pier.span, ref.span)
    assert.equal(pier.x, ref.x)
    assert.equal(pier.y, ref.y)
    assert.equal(pier.level, ref.level)
  }
})
