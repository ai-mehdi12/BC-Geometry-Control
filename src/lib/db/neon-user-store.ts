import { hashPassword, verifyPassword } from "../auth/password"
import { validateNewPassword } from "../auth/password-policy"
import { parseUserRole } from "../auth/roles"
import type { PublicUser, UserRecord } from "../auth/types"
import type { UserStore } from "../auth/user-store"
import type { UpsertUserInput } from "../auth/users-store"
import type { NeonQueryFunction } from "@neondatabase/serverless"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import { isoTimestampString } from "./timestamps"

const DEFAULT_BOOTSTRAP_USERNAME = "supervisor"
const DEFAULT_BOOTSTRAP_PASSWORD = "ChangeMe!Supervisor"

function createId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function toPublicUser(user: UserRecord): PublicUser {
  const { passwordHash: _h, passwordSalt: _s, ...rest } = user
  return rest
}

function readUserRow(row: Record<string, unknown>): UserRecord | null {
  const role = parseUserRole(row.role)
  if (!role) return null
  return {
    id: String(row.id),
    username: String(row.username),
    fullName: String(row.full_name),
    email: String(row.email ?? ""),
    role,
    active: Boolean(row.active),
    lastLogin: row.last_login ? isoTimestampString(row.last_login) : null,
    loginCount: Number(row.login_count) || 0,
    createdAt: isoTimestampString(row.created_at),
    passwordSalt: String(row.password_salt),
    passwordHash: String(row.password_hash),
  }
}

async function activeSupervisorCount(sql: NeonQueryFunction<false, false>, ignoreId?: string) {
  const rows = ignoreId
    ? await sql`SELECT COUNT(*)::int AS count FROM users WHERE role = 'SUPERVISOR' AND active = true AND id <> ${ignoreId}`
    : await sql`SELECT COUNT(*)::int AS count FROM users WHERE role = 'SUPERVISOR' AND active = true`
  return Number((rows[0] as { count?: number })?.count || 0)
}

export function createNeonUserStore(databaseUrl = readDatabaseUrl()): UserStore {
  const url = databaseUrl

  function getSql(): NeonQueryFunction<false, false> {
    const client = createNeonSql(url)
    if (!client) throw new Error("DATABASE_URL is not configured.")
    return client
  }

  return {
    backend: "neon",

    async ensureUserRegistry(now = new Date().toISOString()) {
      const client = getSql()
      const rows = await client`SELECT COUNT(*)::int AS count FROM users`
      if (Number((rows[0] as { count?: number })?.count || 0) > 0) {
        const users = await client`SELECT * FROM users ORDER BY username`
        return { users: users.map(readUserRow).filter((user): user is UserRecord => Boolean(user)) }
      }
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
      await client`
        INSERT INTO users (id, username, full_name, email, role, active, last_login, login_count, created_at, password_salt, password_hash)
        VALUES (
          ${supervisor.id}, ${supervisor.username}, ${supervisor.fullName}, ${supervisor.email},
          ${supervisor.role}, ${supervisor.active}, NULL, 0, ${now}, ${supervisor.passwordSalt}, ${supervisor.passwordHash}
        )
      `
      return { users: [supervisor] }
    },

    async listPublicUsers() {
      await this.ensureUserRegistry()
      const rows = await getSql()`SELECT * FROM users ORDER BY username`
      return rows.map(readUserRow).filter((user): user is UserRecord => Boolean(user)).map(toPublicUser)
    },

    async findUserByUsername(username: string) {
      const text = String(username || "").trim().toLowerCase()
      const rows = await getSql()`SELECT * FROM users WHERE lower(trim(username)) = ${text} LIMIT 1`
      return rows.length ? readUserRow(rows[0] as Record<string, unknown>) : null
    },

    async findUserById(id: string) {
      const rows = await getSql()`SELECT * FROM users WHERE id = ${id} LIMIT 1`
      return rows.length ? readUserRow(rows[0] as Record<string, unknown>) : null
    },

    async authenticateUsernamePassword(username: string, password: string) {
      const user = await this.findUserByUsername(username)
      if (!user || !user.active) return null
      if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) return null
      const stamped = new Date().toISOString()
      const loginCount = (user.loginCount || 0) + 1
      await getSql()`
        UPDATE users SET last_login = ${stamped}, login_count = ${loginCount} WHERE id = ${user.id}
      `
      return toPublicUser({ ...user, lastLogin: stamped, loginCount })
    },

    async createUser(input: UpsertUserInput) {
      await this.ensureUserRegistry()
      const username = String(input.username || "").trim()
      if (!username) return { ok: false as const, message: "Username is required." }
      if (await this.findUserByUsername(username)) return { ok: false as const, message: "That username is already in use." }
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
      await getSql()`
        INSERT INTO users (id, username, full_name, email, role, active, last_login, login_count, created_at, password_salt, password_hash)
        VALUES (
          ${user.id}, ${user.username}, ${user.fullName}, ${user.email}, ${user.role}, ${user.active},
          NULL, 0, ${user.createdAt}, ${user.passwordSalt}, ${user.passwordHash}
        )
      `
      return { ok: true as const, user: toPublicUser(user) }
    },

    async updateUser(id: string, input: Partial<UpsertUserInput>) {
      await this.ensureUserRegistry()
      const current = await this.findUserById(id)
      if (!current) return { ok: false as const, message: "User not found." }
      const role = input.role ?? current.role
      const active = input.active ?? current.active
      const client = getSql()
      if (current.role === "SUPERVISOR" && (role !== "SUPERVISOR" || !active)) {
        if ((await activeSupervisorCount(client, id)) < 1) {
          return { ok: false as const, message: "At least one active Supervisor account must remain." }
        }
      }
      const username = input.username ? String(input.username).trim() : current.username
      if (!username) return { ok: false as const, message: "Username is required." }
      const duplicate = await this.findUserByUsername(username)
      if (duplicate && duplicate.id !== id) return { ok: false as const, message: "That username is already in use." }
      const next: UserRecord = {
        ...current,
        username,
        fullName: input.fullName !== undefined ? String(input.fullName).trim() : current.fullName,
        email: input.email !== undefined ? String(input.email).trim() : current.email,
        role,
        active,
      }
      await client`
        UPDATE users SET
          username = ${next.username},
          full_name = ${next.fullName},
          email = ${next.email},
          role = ${next.role},
          active = ${next.active}
        WHERE id = ${id}
      `
      return { ok: true as const, user: toPublicUser(next) }
    },

    async resetUserPassword(id: string, password: string) {
      const text = String(password || "").trim()
      const passwordCheck = validateNewPassword(text)
      if (!passwordCheck.ok) return passwordCheck
      const current = await this.findUserById(id)
      if (!current) return { ok: false as const, message: "User not found." }
      const { salt, hash } = hashPassword(text)
      await getSql()`UPDATE users SET password_salt = ${salt}, password_hash = ${hash} WHERE id = ${id}`
      return { ok: true as const }
    },

    async deactivateOrDeleteUser(id: string, mode: "deactivate" | "delete") {
      const user = await this.findUserById(id)
      if (!user) return { ok: false as const, message: "User not found." }
      const client = getSql()
      if (user.role === "SUPERVISOR" && user.active && (await activeSupervisorCount(client, mode === "delete" ? id : undefined)) < 1) {
        return { ok: false as const, message: "The last active Supervisor account cannot be removed or deactivated." }
      }
      if (mode === "delete") {
        await client`DELETE FROM users WHERE id = ${id}`
        return { ok: true as const }
      }
      return this.updateUser(id, { active: false })
    },

    async deleteUserById(id: string) {
      await getSql()`DELETE FROM users WHERE id = ${id}`
    },
  }
}

export const neonUserStore = createNeonUserStore()