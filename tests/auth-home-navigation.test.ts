import assert from "node:assert/strict"
import test from "node:test"
import { navigationAfterTransition, navAuthTransition } from "../src/lib/auth-home-navigation"
import { DEFAULT_NAVIGATION } from "../src/lib/navigation-persistence"

test("navigation auth transitions", () => {
  assert.equal(navAuthTransition(null, false), "reset-home")
  assert.equal(navAuthTransition(null, true), "restore-saved")
  assert.equal(navAuthTransition(true, false), "reset-home")
  assert.equal(navAuthTransition(false, true), "reset-home")
  assert.equal(navAuthTransition(true, true), "none")
})

test("fresh login and logout always open the homepage navigation", () => {
  assert.deepEqual(
    navigationAfterTransition("reset-home", { mainMenu: "casting", preparationTab: "segment", castingTab: "erection" }),
    DEFAULT_NAVIGATION,
  )
  assert.deepEqual(
    navigationAfterTransition("restore-saved", { mainMenu: "casting", preparationTab: "segment", castingTab: "erection" }),
    { mainMenu: "casting", preparationTab: "segment", castingTab: "erection" },
  )
})