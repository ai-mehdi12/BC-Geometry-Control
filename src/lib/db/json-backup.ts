import fs from "node:fs"
import path from "node:path"

const DEFAULT_FILES = [
  "data/shared-project.json",
  "data/users.json",
  "data/auth-sessions.json",
] as const

export type JsonBackupResult = { ok: true; directory: string; copied: string[] } | { ok: false; message: string }

/** Copy JSON persistence files to data/backups/pre-ddl-<timestamp>/ (read-only source; does not modify sources). */
export function backupJsonPersistence(cwd = process.cwd(), now = new Date()): JsonBackupResult {
  const stamp = now.toISOString().replace(/[:.]/g, "-")
  const directory = path.join(cwd, "data", "backups", `pre-ddl-${stamp}`)
  const copied: string[] = []

  for (const relative of DEFAULT_FILES) {
    const source = path.join(cwd, relative)
    if (!fs.existsSync(source)) continue
    const destination = path.join(directory, path.basename(relative))
    fs.mkdirSync(directory, { recursive: true })
    fs.copyFileSync(source, destination)
    copied.push(relative)
  }

  if (!copied.length) {
    return { ok: false, message: "No JSON persistence files found to back up." }
  }

  return { ok: true, directory, copied }
}