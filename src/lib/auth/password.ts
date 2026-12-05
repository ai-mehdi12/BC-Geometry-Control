import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto"

const KEY_LENGTH = 64

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, KEY_LENGTH).toString("hex")
  return { salt, hash }
}

export function verifyPassword(password: string, salt: string, expectedHash: string) {
  const hash = scryptSync(password, salt, KEY_LENGTH).toString("hex")
  try {
    return timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(expectedHash, "hex"))
  } catch {
    return false
  }
}