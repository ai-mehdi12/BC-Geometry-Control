export const USER_ROLES = ["SUPERVISOR", "SURVEYOR", "VIEWER"] as const

export type UserRole = (typeof USER_ROLES)[number]

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPERVISOR: "Supervisor",
  SURVEYOR: "Surveyor",
  VIEWER: "Viewer",
}

export function parseUserRole(value: unknown): UserRole | null {
  const text = String(value || "").trim().toUpperCase()
  return USER_ROLES.includes(text as UserRole) ? (text as UserRole) : null
}

export function roleLabel(role: UserRole) {
  return ROLE_LABELS[role]
}