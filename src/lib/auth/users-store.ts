import fs from "node:fs"
import path from "node:path"
import { createJsonSessionStore } from "./json-session-store"
import { hashPassword, verifyPassword } from "./password"
import { sessionsFilePath, usersFilePath } from "./storage-paths"
import { validateNewPassword } from "./password-policy"
import { parseUserRole, type UserRole } from "./roles"
import type { PublicUser, UserRecord } from "./types"

export { sessionsFilePath, usersFilePath } from "./storage-paths"

const DEFAULT_BOOTSTRAP_USERNAME = "supervisor"
const DEFAULT_BOOTSTRAP_PASSWORD = "ChangeMe!Supervisor"

type UsersFile = {
  users: UserRecord[]
}

type SessionsFile = {
  sessions: Record<string, { userId: string; createdAt: string; expiresAt: string }>
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, body: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(body, null, 2))
  fs.renameSync(temporary, file)
}

function createId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function toPublicUser(user: UserRecord): PublicUser {
  const { passwordHash: _h, passwordSalt: _s, ...rest } = user
  return rest
}

function readUsersFile(file = usersFilePath): UsersFile {
  const parsed = readJson<UsersFile>(file, { users: [] })
  return { users: Array.isArray(parsed.users) ? parsed.users.filter(isUserRecord) : [] }
}

function isUserRecord(value: unknown): value is UserRecord {
  if (!value || typeof value !== "object") return false
  const row = value as UserRecord
  return (
    typeof row.id === "string" &&
    typeof row.username === "string" &&
    typeof row.fullName === "string" &&
    typeof row.email === "string" &&
    parseUserRole(row.role) !== null &&
    typeof row.active === "boolean" &&
    typeof row.passwordHash === "string" &&
    typeof row.passwordSalt === "string" &&
    typeof row.createdAt === "string"
  )
}

export function ensureUserRegistry(file = usersFilePath, now = new Date().toISOString()) {
  const store = readUsersFile(file)
  if (store.users.length) return store
  const password = process.env.BC_GEOMETRY_BOOTSTRAP_PASSWORD || DEFAULT_BOOTSTRAP_PASSWORD
  const username = process.env.BC_GEOMETRY_BOOTSTRAP_USERNAME || DEFAULT_BOOTSTRAP_USERNAME
  const { salt, hash } = hashPassword(password)
  const supervisor: UserRecord = {
    id: createId("usr"),
    username,
    fullName: "Default Supervisor",
    email: "supervisor@envico.local",
    role: "SUPERVISOR",
    active: true,
    lastLogin: null,
    loginCount: 0,
    createdAt: now,
    passwordSalt: salt,
    passwordHash: hash,
  }
  const next = { users: [supervisor] }
  writeJson(file, next)
  return next
}

export function listPublicUsers(file = usersFilePath) {
  ensureUserRegistry(file)
  return readUsersFile(file).users.map(toPublicUser)
}

export function findUserByUsername(username: string, file = usersFilePath) {
  const text = String(username || "").trim().toLowerCase()
  return readUsersFile(file).users.find((user) => user.username.toLowerCase() === text) || null
}

export function findUserById(id: string, file = usersFilePath) {
  return readUsersFile(file).users.find((user) => user.id === id) || null
}

function writeUsers(users: UserRecord[], file = usersFilePath) {
  writeJson(file, { users })
}

function activeSupervisorCount(users: UserRecord[], ignoreId?: string) {
  return users.filter((user) => user.role === "SUPERVISOR" && user.active && user.id !== ignoreId).length
}

export function authenticateUsernamePassword(username: string, password: string, file = usersFilePath) {
  ensureUserRegistry(file)
  const store = readUsersFile(file)
  const user = store.users.find((row) => row.username.toLowerCase() === String(username || "").trim().toLowerCase())
  if (!user || !user.active) return null
  if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) return null
  const stamped = new Date().toISOString()
  const next = store.users.map((row) =>
    row.id === user.id ? { ...row, lastLogin: stamped, loginCount: (row.loginCount || 0) + 1 } : row,
  )
  writeUsers(next, file)
  const updated = next.find((row) => row.id === user.id)!
  return toPublicUser(updated)
}

export type UpsertUserInput = {
  username: string
  fullName: string
  email: string
  role: UserRole
  active: boolean
  password?: string
}

export function createUser(input: UpsertUserInput, file = usersFilePath) {
  ensureUserRegistry(file)
  const store = readUsersFile(file)
  const username = String(input.username || "").trim()
  if (!username) return { ok: false as const, message: "Username is required." }
  if (store.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
    return { ok: false as const, message: "That username is already in use." }
  }
  const password = String(input.password || "").trim()
  const passwordCheck = validateNewPassword(password)
  if (!passwordCheck.ok) return passwordCheck
  const { salt, hash } = hashPassword(password)
  const user: UserRecord = {
    id: createId("usr"),
    username,
    fullName: String(input.fullName || "").trim() || username,
    email: String(input.email || "").trim(),
    role: input.role,
    active: input.active !== false,
    lastLogin: null,
    loginCount: 0,
    createdAt: new Date().toISOString(),
    passwordSalt: salt,
    passwordHash: hash,
  }
  writeUsers([...store.users, user], file)
  return { ok: true as const, user: toPublicUser(user) }
}

export function updateUser(id: string, input: Partial<UpsertUserInput>, file = usersFilePath) {
  ensureUserRegistry(file)
  const store = readUsersFile(file)
  const index = store.users.findIndex((user) => user.id === id)
  if (index < 0) return { ok: false as const, message: "User not found." }
  const current = store.users[index]!
  const role = input.role ?? current.role
  const active = input.active ?? current.active
  if (current.role === "SUPERVISOR" && (role !== "SUPERVISOR" || !active)) {
    if (activeSupervisorCount(store.users, id) < 1) {
      return { ok: false as const, message: "At least one active Supervisor account must remain." }
    }
  }
  const username = input.username ? String(input.username).trim() : current.username
  if (!username) return { ok: false as const, message: "Username is required." }
  if (store.users.some((user) => user.id !== id && user.username.toLowerCase() === username.toLowerCase())) {
    return { ok: false as const, message: "That username is already in use." }
  }
  const next: UserRecord = {
    ...current,
    username,
    fullName: input.fullName !== undefined ? String(input.fullName).trim() : current.fullName,
    email: input.email !== undefined ? String(input.email).trim() : current.email,
    role,
    active,
  }
  const users = [...store.users]
  users[index] = next
  writeUsers(users, file)
  return { ok: true as const, user: toPublicUser(next) }
}

export function resetUserPassword(id: string, password: string, file = usersFilePath) {
  const text = String(password || "").trim()
  const passwordCheck = validateNewPassword(text)
  if (!passwordCheck.ok) return passwordCheck
  ensureUserRegistry(file)
  const store = readUsersFile(file)
  const index = store.users.findIndex((user) => user.id === id)
  if (index < 0) return { ok: false as const, message: "User not found." }
  const { salt, hash } = hashPassword(text)
  const users = [...store.users]
  users[index] = { ...users[index]!, passwordSalt: salt, passwordHash: hash }
  writeUsers(users, file)
  return { ok: true as const }
}

export function deactivateOrDeleteUser(id: string, mode: "deactivate" | "delete", file = usersFilePath) {
  ensureUserRegistry(file)
  const store = readUsersFile(file)
  const user = store.users.find((row) => row.id === id)
  if (!user) return { ok: false as const, message: "User not found." }
  if (user.role === "SUPERVISOR" && user.active && activeSupervisorCount(store.users, mode === "delete" ? id : undefined) < 1) {
    return { ok: false as const, message: "The last active Supervisor account cannot be removed or deactivated." }
  }
  if (mode === "delete") {
    writeUsers(store.users.filter((row) => row.id !== id), file)
    return { ok: true as const }
  }
  return updateUser(id, { active: false })
}

export function readSessions(file = sessionsFilePath): SessionsFile {
  const parsed = readJson<SessionsFile>(file, { sessions: {} })
  return { sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {} }
}

export function writeSessions(sessions: SessionsFile["sessions"], file = sessionsFilePath) {
  writeJson(file, { sessions })
}

/** Local JSON session file (hashed tokens). Prefer `getSessionStore()` in API routes. */
export function createSession(userId: string, ttlHours = 12, file = sessionsFilePath) {
  return createJsonSessionStore(file).createSession(userId, ttlHours)
}

export function purgeExpiredSessions(sessions: SessionsFile["sessions"]) {
  const now = Date.now()
  for (const [token, row] of Object.entries(sessions)) {
    if (new Date(row.expiresAt).getTime() <= now) delete sessions[token]
  }
}

export function deleteSession(token: string, file = sessionsFilePath) {
  return createJsonSessionStore(file).revokeSession(token)
}

/** Cutover helper: invalidate JSON session file (always safe to clear on disk). */
export function clearAllSessions(file = sessionsFilePath) {
  return createJsonSessionStore(file).clearAllSessions()
}

export async function sessionUserForToken(token: string, usersFile = usersFilePath, sessionsFile = sessionsFilePath) {
  const text = String(token || "").trim()
  if (!text) return null
  const userId = await createJsonSessionStore(sessionsFile).resolveUserId(text)
  if (!userId) return null
  const user = findUserById(userId, usersFile)
  if (!user || !user.active) return null
  return toPublicUser(user)
}