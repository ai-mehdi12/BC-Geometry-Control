import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { createJsonSessionStore } from "../src/lib/auth/json-session-store"
import { hashSessionToken } from "../src/lib/auth/session-token"

test("json session store hashes tokens and resolves user id", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-sess-"))
  const file = path.join(dir, "auth-sessions.json")
  const store = createJsonSessionStore(file)
  const created = await store.createSession("usr_test")
  assert.match(created.token, /^[A-Za-z0-9_-]+$/)
  const fileBody = JSON.parse(fs.readFileSync(file, "utf8")) as { sessions: Record<string, unknown> }
  assert.equal(Object.keys(fileBody.sessions).length, 1)
  const onlyKey = Object.keys(fileBody.sessions)[0]
  assert.equal(onlyKey, hashSessionToken(created.token))
  assert.equal(await store.resolveUserId(created.token), "usr_test")
  assert.equal(await store.resolveUserId("wrong-token"), null)
  await store.revokeSession(created.token)
  assert.equal(await store.resolveUserId(created.token), null)
})