import assert from "node:assert/strict"
import test from "node:test"
import { assertNeonDevelopmentDdlAllowed } from "../src/lib/db/neon-dev-guard"

test("assertNeonDevelopmentDdlAllowed requires development target", () => {
  assert.throws(
    () =>
      assertNeonDevelopmentDdlAllowed({
        DATABASE_URL: "postgresql://user:pass@ep-dev.example.aws.neon.tech/neondb",
        BC_GEOMETRY_NEON_TARGET: "",
      }),
    /BC_GEOMETRY_NEON_TARGET=development/,
  )
})

test("assertNeonDevelopmentDdlAllowed blocks production-like hosts", () => {
  assert.throws(
    () =>
      assertNeonDevelopmentDdlAllowed({
        DATABASE_URL: "postgresql://user:pass@ep-my-prod.example.aws.neon.tech/neondb",
        BC_GEOMETRY_NEON_TARGET: "development",
      }),
    /blocked pattern/i,
  )
})

test("assertNeonDevelopmentDdlAllowed passes for development host", () => {
  const result = assertNeonDevelopmentDdlAllowed({
    DATABASE_URL: "postgresql://user:pass@ep-dev-branch.example.aws.neon.tech/neondb",
    BC_GEOMETRY_NEON_TARGET: "development",
  })
  assert.match(result.host, /neon\.tech/)
})