import assert from "node:assert/strict"
import test from "node:test"
import { canonicalProjectRecordSha256 } from "../src/lib/db/json-import-canonical"
import { loadImportBundle } from "../src/lib/db/json-import-load"
import { defaultJsonImportPaths } from "../src/lib/db/json-import-plan"
import { neonProjectStore } from "../src/lib/db/neon-project-store"
import { neonUserStore } from "../src/lib/db/neon-user-store"

const hasDatabase = Boolean(process.env.DATABASE_URL?.trim())

test(
  "neon project store reads imported registry projects",
  { skip: !hasDatabase },
  async () => {
    const loaded = loadImportBundle(defaultJsonImportPaths())
    assert.equal(loaded.ok, true)
    const registry = await neonProjectStore.listProjectMetadata()
    assert.ok(registry.length >= loaded.bundle.store.registry.length)

    for (const meta of loaded.bundle.store.registry) {
      const source = loaded.bundle.store.projects[meta.id]
      const opened = await neonProjectStore.readProjectRecord(meta.id)
      assert.ok(opened, `missing project ${meta.id}`)
      const left = canonicalProjectRecordSha256(source!)
      const right = canonicalProjectRecordSha256(opened.record)
      assert.equal(left, right, `hash mismatch for ${meta.id}`)
    }
  },
)

test(
  "neon user store lists imported users",
  { skip: !hasDatabase },
  async () => {
    const loaded = loadImportBundle(defaultJsonImportPaths())
    assert.equal(loaded.ok, true)
    const listed = await neonUserStore.listPublicUsers()
    assert.ok(listed.length >= loaded.bundle.users.length)
    for (const user of loaded.bundle.users) {
      const row = await neonUserStore.findUserById(user.id)
      assert.ok(row)
      assert.equal(row.passwordHash, user.passwordHash)
      assert.equal(row.role, user.role)
    }
  },
)