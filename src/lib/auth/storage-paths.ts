import path from "node:path"

export const usersFilePath = path.join(process.cwd(), "data", "users.json")
export const sessionsFilePath = path.join(process.cwd(), "data", "auth-sessions.json")