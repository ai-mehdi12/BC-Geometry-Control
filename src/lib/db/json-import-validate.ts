import { castingScopeKey, normalizeCastingApprovals } from "../casting-approval"
import { projectIdentity } from "../storage/shared-file"
import { reviewSurveyRecords } from "../survey-submission"
import type { LoadedImportBundle } from "./json-import-load"

export type ImportValidationIssue = {
  code: string
  projectId?: string
  bcmKey?: string
  nodeId?: string
  message: string
}

export function validateImportBundle(bundle: LoadedImportBundle): { ok: true } | { ok: false; issues: ImportValidationIssue[] } {
  const issues: ImportValidationIssue[] = []

  const usernames = new Set<string>()
  const userIds = new Set<string>()
  for (const user of bundle.users) {
    const key = user.username.trim().toLowerCase()
    if (usernames.has(key)) issues.push({ code: "DUPLICATE_USERNAME", message: `Duplicate username: ${user.username}` })
    usernames.add(key)
    if (userIds.has(user.id)) issues.push({ code: "DUPLICATE_USER_ID", message: `Duplicate user id: ${user.id}` })
    userIds.add(user.id)
  }

  const identities = new Map<string, string>()
  for (const meta of bundle.store.registry) {
    const key = projectIdentity(meta.name, meta.packageName)
    const existing = identities.get(key)
    if (existing && existing !== meta.id) {
      issues.push({
        code: "DUPLICATE_PROJECT_IDENTITY",
        projectId: meta.id,
        message: `Project and package combination duplicates ${existing}: ${meta.name} / ${meta.packageName}`,
      })
    }
    identities.set(key, meta.id)
  }

  for (const meta of bundle.store.registry) {
    const record = bundle.store.projects[meta.id]
    if (!record) continue
    const projectId = String(record.projectId || meta.id).trim()
    if (projectId !== meta.id) {
      issues.push({
        code: "PROJECT_ID_MISMATCH",
        projectId: meta.id,
        message: `Record projectId "${projectId}" does not match registry id ${meta.id}.`,
      })
    }

    const { review } = reviewSurveyRecords((record as { surveys?: unknown }).surveys)
    for (const item of review) {
      issues.push({
        code: "AMBIGUOUS_SURVEY_RECORD",
        projectId: meta.id,
        bcmKey: item.bcmKey,
        nodeId: item.nodeId,
        message: item.reason,
      })
    }

    const casting = normalizeCastingApprovals((record as { castingApproval?: unknown }).castingApproval)
    const castingIds = new Set<string>()
    for (const [scopeKey, list] of Object.entries(casting.byScope)) {
      let approved = 0
      for (const row of list) {
        if (castingIds.has(row.id)) {
          issues.push({
            code: "DUPLICATE_CASTING_ID",
            projectId: meta.id,
            message: `Duplicate casting approval id ${row.id} in scope ${scopeKey}.`,
          })
        }
        castingIds.add(row.id)
        if (row.status === "approved") approved += 1
        const scope = castingScopeKey(row.projectId, row.packageName, row.bcmKey, row.nextNodeId)
        if (scope !== scopeKey) {
          issues.push({
            code: "CASTING_SCOPE_KEY_MISMATCH",
            projectId: meta.id,
            message: `Casting scope key mismatch for approval ${row.id}.`,
          })
        }
      }
      if (approved > 1) {
        issues.push({
          code: "MULTIPLE_ACTIVE_CASTING",
          projectId: meta.id,
          message: `More than one approved casting record in scope ${scopeKey}.`,
        })
      }
    }

    const rawSurveys = (record as { surveys?: { byGroup?: Record<string, { nodes?: Record<string, { approved?: unknown; history?: unknown[] }> }> } }).surveys
    for (const [bcmKey, group] of Object.entries(rawSurveys?.byGroup || {})) {
      for (const [nodeId, node] of Object.entries(group?.nodes || {})) {
        const history = Array.isArray(node?.history) ? node.history : []
        if (node?.approved && history.length) {
          issues.push({
            code: "SURVEY_ACTIVE_WITH_HISTORY",
            projectId: meta.id,
            bcmKey,
            nodeId,
            message: "Node has both approved survey and history entries.",
          })
        }
      }
    }

    const surveysReview = reviewSurveyRecords((record as { surveys?: unknown }).surveys)
    const surveys = surveysReview.surveys
    const submissionIds = new Set<string>()
    for (const [bcmKey, group] of Object.entries(surveys.byGroup)) {
      for (const [nodeId, node] of Object.entries(group.nodes)) {
        const activeIds: string[] = []
        if (node.approved) activeIds.push(node.approved.id)
        if (activeIds.length > 1) {
          issues.push({
            code: "MULTIPLE_ACTIVE_SURVEY",
            projectId: meta.id,
            bcmKey,
            nodeId,
            message: "More than one active survey on node.",
          })
        }
        for (const snapshot of [...(node.approved ? [node.approved] : []), ...node.history]) {
          if (submissionIds.has(snapshot.id)) {
            issues.push({
              code: "DUPLICATE_SURVEY_ID",
              projectId: meta.id,
              bcmKey,
              nodeId,
              message: `Duplicate survey submission id ${snapshot.id}.`,
            })
          }
          submissionIds.add(snapshot.id)
        }
      }
    }
  }

  if (issues.length) return { ok: false, issues }
  return { ok: true }
}