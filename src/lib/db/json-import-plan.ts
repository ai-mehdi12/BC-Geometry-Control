import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { normalizeCastingApprovals } from "../casting-approval"
import { normalizeFormTraveller } from "../form-traveller"
import { engineeringSnapshot } from "../storage/shared-file"
import { normalizeSurveys } from "../survey-submission"
import { canonicalProjectRecordSha256 } from "./json-import-canonical"

export type JsonImportPaths = {
  sharedProjectPath: string
  usersPath: string
}

export type JsonImportCounts = {
  projects: number
  legacyByName: number
  users: number
  surveyGroups: number
  surveyNodes: number
  surveyActive: number
  surveyHistorical: number
  castingApprovals: number
  castingApproved: number
  castingCancelled: number
  formTravellerNodes: number
  formTravellerApproved: number
}

export type ProjectRecordChecksum = { projectId: string; recordSha256: string }

export type JsonImportPlan = {
  counts: JsonImportCounts
  checksums: { sharedProjectSha256: string; usersSha256: string }
  projectChecksums: ProjectRecordChecksum[]
  warnings: string[]
}

type SharedStore = {
  registry?: Array<{ id: string; name: string; packageName: string; createdAt: string; updatedAt: string }>
  projects?: Record<string, Record<string, unknown>>
  legacyByName?: Record<string, unknown>
  active?: string
  activeId?: string
  savedAt?: string
}

function sha256File(file: string) {
  const data = fs.readFileSync(file)
  return createHash("sha256").update(data).digest("hex")
}

function readJsonFile(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"))
}

/** Inventory JSON sources for migration (no database writes). */
export function buildJsonImportPlan(paths: JsonImportPaths): JsonImportPlan {
  const warnings: string[] = []
  const counts: JsonImportCounts = {
    projects: 0,
    legacyByName: 0,
    users: 0,
    surveyGroups: 0,
    surveyNodes: 0,
    surveyActive: 0,
    surveyHistorical: 0,
    castingApprovals: 0,
    castingApproved: 0,
    castingCancelled: 0,
    formTravellerNodes: 0,
    formTravellerApproved: 0,
  }

  if (!fs.existsSync(paths.sharedProjectPath)) warnings.push(`Missing ${paths.sharedProjectPath}`)
  if (!fs.existsSync(paths.usersPath)) warnings.push(`Missing ${paths.usersPath}`)

  const checksums = {
    sharedProjectSha256: fs.existsSync(paths.sharedProjectPath) ? sha256File(paths.sharedProjectPath) : "",
    usersSha256: fs.existsSync(paths.usersPath) ? sha256File(paths.usersPath) : "",
  }
  const projectChecksums: ProjectRecordChecksum[] = []

  if (fs.existsSync(paths.usersPath)) {
    const usersFile = readJsonFile(paths.usersPath) as { users?: unknown[] }
    counts.users = Array.isArray(usersFile.users) ? usersFile.users.length : 0
  }

  if (fs.existsSync(paths.sharedProjectPath)) {
    const store = readJsonFile(paths.sharedProjectPath) as SharedStore
    const registry = Array.isArray(store.registry) ? store.registry : []
    const projectIds = registry.length
      ? registry.map((item) => item.id)
      : Object.keys(store.projects || {})
    counts.projects = projectIds.length
    counts.legacyByName = Object.keys(store.legacyByName || {}).length

    for (const id of projectIds) {
      const record = store.projects?.[id]
      if (!record || typeof record !== "object") continue
      projectChecksums.push({
        projectId: id,
        recordSha256: canonicalProjectRecordSha256(record),
      })
      const engineering = engineeringSnapshot(record)
      if (!engineering) continue

      const surveys = normalizeSurveys((record as { surveys?: unknown }).surveys)
      for (const [bcmKey, group] of Object.entries(surveys.byGroup)) {
        counts.surveyGroups += 1
        for (const node of Object.values(group.nodes)) {
          counts.surveyNodes += 1
          if (node.approved) counts.surveyActive += 1
          counts.surveyHistorical += node.history.length
        }
      }

      const casting = normalizeCastingApprovals((record as { castingApproval?: unknown }).castingApproval)
      for (const list of Object.values(casting.byScope)) {
        for (const row of list) {
          counts.castingApprovals += 1
          if (row.status === "approved") counts.castingApproved += 1
          if (row.status === "cancelled") counts.castingCancelled += 1
        }
      }

      const ft = normalizeFormTraveller((record as { formTraveller?: unknown }).formTraveller)
      for (const group of Object.values(ft.byGroup)) {
        for (const node of Object.values(group.nodes)) {
          counts.formTravellerNodes += 1
          if (node.approved) counts.formTravellerApproved += 1
        }
      }
    }
  }

  return { counts, checksums, projectChecksums, warnings }
}

export function defaultJsonImportPaths(cwd = process.cwd()): JsonImportPaths {
  return {
    sharedProjectPath: path.join(cwd, "data", "shared-project.json"),
    usersPath: path.join(cwd, "data", "users.json"),
  }
}