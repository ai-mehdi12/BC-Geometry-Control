import type { UserRole } from "./roles"

export type PublicUser = {
  id: string
  username: string
  fullName: string
  email: string
  role: UserRole
  active: boolean
  lastLogin: string | null
  loginCount: number
  createdAt: string
}

export type SessionUser = Pick<PublicUser, "id" | "username" | "fullName" | "email" | "role">

export type UserRecord = PublicUser & {
  passwordSalt: string
  passwordHash: string
}

export type AuthSession = {
  token: string
  userId: string
  createdAt: string
  expiresAt: string
}