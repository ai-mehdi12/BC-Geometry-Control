import assert from "node:assert/strict"
import test from "node:test"
import { createJsonLoginRateLimiter } from "../src/lib/auth/login-rate-limit"

test("json login rate limiter locks after repeated failures", async () => {
  const limiter = createJsonLoginRateLimiter()
  const bucket = "user\u001f127.0.0.1"
  assert.equal((await limiter.check(bucket)).allowed, true)
  for (let i = 0; i < 8; i++) await limiter.recordFailure(bucket)
  const blocked = await limiter.check(bucket)
  assert.equal(blocked.allowed, false)
  if (!blocked.allowed) assert.ok(blocked.retryAfterSeconds >= 1)
  await limiter.recordSuccess(bucket)
  assert.equal((await limiter.check(bucket)).allowed, true)
})