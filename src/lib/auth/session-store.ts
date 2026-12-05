export type CreatedSession = {
  token: string
  expiresAt: string
}

export interface SessionStore {
  readonly backend: "json" | "neon"
  createSession(userId: string, ttlHours?: number): Promise<CreatedSession>
  resolveUserId(token: string): Promise<string | null>
  revokeSession(token: string): Promise<void>
  clearAllSessions(): Promise<void>
}