import fs from "node:fs"
import path from "node:path"
import { sessionsFilePath } from "./storage-paths"
import { generateSessionToken, hashSessionToken, readSessionTtlHours } from "./session-token"
import type { CreatedSession, SessionStore } from "./session-store"

type SessionRow = { userId: string; createdAt: string; expiresAt: string }

type SessionsFile = {
  sessions: Record<string, SessionRow>
}

function readJson(file: string, fallback: SessionsFile): SessionsFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as SessionsFile
    return { sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {} }
  } catch {
    return fallback
  }
}

function writeJson(file: string, body: SessionsFile) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(body, null, 2))
  fs.renameSync(temporary, file)
}

function purgeExpiredRows(sessions: Record<string, SessionRow>) {
  const now = Date.now()
  for (const [hash, row] of Object.entries(sessions)) {
    if (new Date(row.expiresAt).getTime() <= now) delete sessions[hash]
  }
}

export function createJsonSessionStore(file = sessionsFilePath): SessionStore {
  return {
    backend: "json",

    async createSession(userId, ttlHours = readSessionTtlHours()) {
      const token = generateSessionToken()
      const tokenHash = hashSessionToken(token)
      const createdAt = new Date().toISOString()
      const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString()
      const store = readJson(file, { sessions: {} })
      const sessions = { ...store.sessions, [tokenHash]: { userId, createdAt, expiresAt } }
      purgeExpiredRows(sessions)
      writeJson(file, { sessions })
      return { token, expiresAt } satisfies CreatedSession
    },

    async resolveUserId(token) {
      const text = String(token || "").trim()
      if (!text) return null
      const tokenHash = hashSessionToken(text)
      const store = readJson(file, { sessions: {} })
      const sessions = { ...store.sessions }
      purgeExpiredRows(sessions)
      const row = sessions[tokenHash]
      if (!row || new Date(row.expiresAt).getTime() <= Date.now()) return null
      if (Object.keys(sessions).length !== Object.keys(store.sessions).length) {
        writeJson(file, { sessions })
      }
      return row.userId
    },

    async revokeSession(token) {
      const text = String(token || "").trim()
      if (!text) return
      const tokenHash = hashSessionToken(text)
      const store = readJson(file, { sessions: {} })
      if (!store.sessions[tokenHash]) return
      const sessions = { ...store.sessions }
      delete sessions[tokenHash]
      writeJson(file, { sessions })
    },

    async clearAllSessions() {
      writeJson(file, { sessions: {} })
    },
  }
}

export const jsonSessionStore = createJsonSessionStore()