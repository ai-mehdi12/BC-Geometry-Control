import type { PublicUser, UserRecord } from "./types"
import type { UpsertUserInput } from "./users-store"

export interface UserStore {
  readonly backend: "json" | "neon"
  ensureUserRegistry(now?: string): Promise<{ users: UserRecord[] }>
  listPublicUsers(): Promise<PublicUser[]>
  findUserByUsername(username: string): Promise<UserRecord | null>
  findUserById(id: string): Promise<UserRecord | null>
  authenticateUsernamePassword(username: string, password: string): Promise<PublicUser | null>
  createUser(input: UpsertUserInput): Promise<{ ok: true; user: PublicUser } | { ok: false; message: string }>
  updateUser(id: string, input: Partial<UpsertUserInput>): Promise<{ ok: true; user: PublicUser } | { ok: false; message: string }>
  resetUserPassword(id: string, password: string): Promise<{ ok: true } | { ok: false; message: string }>
  deactivateOrDeleteUser(id: string, mode: "deactivate" | "delete"): Promise<{ ok: true } | { ok: false; message: string }>
  deleteUserById?(id: string): Promise<void>
}