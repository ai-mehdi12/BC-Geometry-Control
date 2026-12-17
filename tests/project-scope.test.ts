import assert from "node:assert/strict"
import test from "node:test"
import {
  NO_APPROVED_BC_BRIDGES,
  NO_BCM_GROUPS,
  NO_SAVED_PROJECTS,
  SELECT_BCM,
  SELECT_PACKAGE,
  SELECT_VALID_PROJECT,
  downstreamScopeNotice,
  packagesFor,
  projectNames,
  scopeNotice,
} from "../src/lib/project-scope"

const records = [
  { id: "a", name: "VIA06", packageName: "P684_P687" },
  { id: "b", name: "VIA06", packageName: "P1170_P1218" },
  { id: "c", name: "Other", packageName: "P1" },
]

test("project and package lists stay inside the saved records", () => {
  assert.deepEqual(projectNames(records), ["VIA06", "Other"])
  assert.deepEqual(packagesFor(records, "VIA06").map((item) => item.packageName), ["P684_P687", "P1170_P1218"])
  assert.deepEqual(packagesFor(records, "Other").map((item) => item.id), ["c"])
  assert.deepEqual(packagesFor(records, "Missing"), [])
})

test("scope notices ask for a saved project before showing BCM data", () => {
  const base = {
    catalogReady: true,
    projectCount: 2,
    projectName: "VIA06",
    projectAvailable: true,
    packageName: "P684_P687",
    bcmCount: 1,
    bcmSelected: true,
    pending: false,
  }
  assert.equal(scopeNotice({ ...base, catalogReady: false, projectCount: 0 }), null)
  assert.equal(scopeNotice({ ...base, projectCount: 0 }), NO_SAVED_PROJECTS)
  assert.equal(scopeNotice({ ...base, projectName: "", projectAvailable: false }), SELECT_VALID_PROJECT)
  assert.equal(scopeNotice({ ...base, packageName: "" }), SELECT_PACKAGE)
  assert.equal(scopeNotice({ ...base, bcmCount: 0, bcmSelected: false }), NO_BCM_GROUPS)
  assert.equal(scopeNotice({ ...base, bcmSelected: false }), SELECT_BCM)
  assert.equal(scopeNotice(base), null)
})

test("downstream selectors stay on approved BCMs", () => {
  const base = {
    catalogReady: true,
    scopesReady: true,
    approvedProjectCount: 1,
    projectName: "VIA06",
    projectAvailable: true,
    packageName: "P684_P687",
    approvedBcmCount: 1,
    bcmSelected: false,
    pending: false,
  }
  assert.equal(downstreamScopeNotice({ ...base, approvedProjectCount: 0 }), NO_APPROVED_BC_BRIDGES)
  assert.equal(downstreamScopeNotice({ ...base, approvedBcmCount: 0 }), NO_APPROVED_BC_BRIDGES)
  assert.equal(downstreamScopeNotice(base), "Select a BCM.")
  assert.equal(downstreamScopeNotice({ ...base, bcmSelected: true }), null)
  assert.equal(downstreamScopeNotice({ ...base, scopesReady: false }), "Loading the selected project.")
})
