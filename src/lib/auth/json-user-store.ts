import type { UserStore } from "./user-store"
import {
  authenticateUsernamePassword,
  createUser,
  deactivateOrDeleteUser,
  ensureUserRegistry,
  findUserById,
  findUserByUsername,
  listPublicUsers,
  resetUserPassword,
  updateUser,
} from "./users-store"

export const jsonUserStore: UserStore = {
  backend: "json",
  async ensureUserRegistry(now?: string) {
    return ensureUserRegistry(undefined, now)
  },
  async listPublicUsers() {
    return listPublicUsers()
  },
  async findUserByUsername(username: string) {
    return findUserByUsername(username)
  },
  async findUserById(id: string) {
    return findUserById(id)
  },
  async authenticateUsernamePassword(username: string, password: string) {
    return authenticateUsernamePassword(username, password)
  },
  async createUser(input) {
    return createUser(input)
  },
  async updateUser(id, input) {
    return updateUser(id, input)
  },
  async resetUserPassword(id, password) {
    return resetUserPassword(id, password)
  },
  async deactivateOrDeleteUser(id, mode) {
    return deactivateOrDeleteUser(id, mode)
  },
}