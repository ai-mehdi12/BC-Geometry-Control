import type { NeonQueryFunction, NeonQueryFunctionInTransaction } from "@neondatabase/serverless"
import { normalizeBcBridgeApprovals } from "../bc-bridge-approval"
import type { CastingApproval } from "../casting-approval"
import type { FtRecord } from "../form-traveller"
import { normalizeCastingApprovals } from "../casting-approval"
import { normalizeFormTraveller } from "../form-traveller"
import { normalizeSurveys, type SurveySnapshot } from "../survey-submission"
import type { ProjectMetadata } from "../storage/shared-file"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import type { ProjectRecordLike } from "./json-import-load"

export type ProjectPersistCounters = {
  users: number
  projects: number
  legacyByName: number
  surveyGroups: number
  surveyNodes: number
  surveySubmissions: number
  formTravellerRecords: number
  formTravellerNodes: number
  castingApprovals: number
}

export type SqlWriter = NeonQueryFunction<false, false> | NeonQueryFunctionInTransaction<false, false>

export function parseIsoTimestamp(value: string | null | undefined, label: string, required = false) {
  const text = String(value || "").trim()
  if (!text) {
    if (required) throw new Error(`Missing required timestamp: ${label}`)
    return null
  }
  const ms = Date.parse(text)
  if (!Number.isFinite(ms)) throw new Error(`Invalid timestamp for ${label}`)
  return new Date(ms).toISOString()
}

function castingPayload(row: CastingApproval) {
  return {
    projectName: row.projectName,
    bcmLabel: row.bcmLabel,
    existingNodeId: row.existingNodeId,
    existingLabel: row.existingLabel,
    nextLabel: row.nextLabel,
    surveyRecordId: row.surveyRecordId,
    stageName: row.stageName,
    surveyStageId: row.surveyStageId,
    surveyStageName: row.surveyStageName,
    surveyedOn: row.surveyedOn,
    sourceRecordId: row.sourceRecordId,
    settingOutZ: row.settingOutZ,
    settingOutY: row.settingOutY,
    siteZ: row.siteZ,
    siteY: row.siteY,
    wetConcreteZ: row.wetConcreteZ,
    targetZ: row.targetZ,
    targetY: row.targetY,
    history: row.history,
    formSetting: row.formSetting,
  }
}

function bump(counters: ProjectPersistCounters | null, key: keyof ProjectPersistCounters) {
  if (counters) counters[key] += 1
}

/** SQL statements to upsert one full project record (workflow tables replaced per project). */
export function buildProjectQueries(
  txn: SqlWriter,
  meta: ProjectMetadata,
  record: ProjectRecordLike,
  counters: ProjectPersistCounters | null = null,
) {
  const projectId = meta.id
  const info = (record.info || {}) as { projectName?: string; packageName?: string }
  const projectName = String(info.projectName || meta.name).trim() || meta.name
  const packageName = String(info.packageName || meta.packageName).trim()
  const createdAt = parseIsoTimestamp(meta.createdAt, `projects.${projectId}.createdAt`, true)!
  const updatedAt = parseIsoTimestamp(meta.updatedAt, `projects.${projectId}.updatedAt`, true)!

  const queries = [
    txn`DELETE FROM survey_nodes WHERE project_id = ${projectId}`,
    txn`DELETE FROM survey_groups WHERE project_id = ${projectId}`,
    txn`DELETE FROM survey_submissions WHERE project_id = ${projectId}`,
    txn`DELETE FROM form_traveller_nodes WHERE project_id = ${projectId}`,
    txn`DELETE FROM form_traveller_records WHERE project_id = ${projectId}`,
    txn`DELETE FROM casting_approvals WHERE project_id = ${projectId}`,
    txn`
      INSERT INTO projects (id, project_name, package_name, created_at, updated_at)
      VALUES (${projectId}, ${projectName}, ${packageName}, ${createdAt}, ${updatedAt})
      ON CONFLICT (id) DO UPDATE SET
        project_name = EXCLUDED.project_name,
        package_name = EXCLUDED.package_name,
        updated_at = EXCLUDED.updated_at
    `,
  ]
  bump(counters, "projects")

  const segment = record.segment as { group?: number } | undefined
  const surveys = normalizeSurveys(record.surveys)
  const formTraveller = normalizeFormTraveller(record.formTraveller)
  const formTravellerMeta: Record<string, { selectedNextId: string }> = {}
  for (const [bcmKey, group] of Object.entries(formTraveller.byGroup)) {
    formTravellerMeta[bcmKey] = { selectedNextId: group.selectedNextId || "" }
  }
  const constructionDeflection = record.constructionDeflection as { group?: number } | undefined
  const controlLine = record.controlLine as { group?: number } | undefined
  const settingOut = record.settingOut as { group?: number } | undefined

  queries.push(
    txn`
      INSERT INTO project_engineering (
        project_id, updated_at, info, horizontal, vertical, show_circles, span, segment,
        construction_deflection, control_line, setting_out, applied
      )
      VALUES (
        ${projectId},
        ${updatedAt},
        ${JSON.stringify(record.info ?? {})}::jsonb,
        ${JSON.stringify(record.horizontal ?? [])}::jsonb,
        ${JSON.stringify(record.vertical ?? [])}::jsonb,
        ${Boolean(record.showCircles)},
        ${JSON.stringify(record.span ?? {})}::jsonb,
        ${JSON.stringify(record.segment ?? {})}::jsonb,
        ${JSON.stringify(record.constructionDeflection ?? {})}::jsonb,
        ${JSON.stringify(record.controlLine ?? {})}::jsonb,
        ${JSON.stringify(record.settingOut ?? {})}::jsonb,
        ${record.applied == null ? null : JSON.stringify(record.applied)}::jsonb
      )
      ON CONFLICT (project_id) DO UPDATE SET
        updated_at = EXCLUDED.updated_at,
        info = EXCLUDED.info,
        horizontal = EXCLUDED.horizontal,
        vertical = EXCLUDED.vertical,
        show_circles = EXCLUDED.show_circles,
        span = EXCLUDED.span,
        segment = EXCLUDED.segment,
        construction_deflection = EXCLUDED.construction_deflection,
        control_line = EXCLUDED.control_line,
        setting_out = EXCLUDED.setting_out,
        applied = EXCLUDED.applied
    `,
    txn`
      INSERT INTO project_ui_selection (
        project_id, segment_group_index, survey_group_index, form_traveller_group_index,
        setting_out_group_index, construction_deflection_group_index, control_line_group_index,
        form_traveller_group_meta
      )
      VALUES (
        ${projectId},
        ${Number(segment?.group) || 0},
        ${Number(surveys.group) || 0},
        ${Number(formTraveller.group) || 0},
        ${Number(settingOut?.group) || 0},
        ${Number(constructionDeflection?.group) || 0},
        ${Number(controlLine?.group) || 0},
        ${JSON.stringify(formTravellerMeta)}::jsonb
      )
      ON CONFLICT (project_id) DO UPDATE SET
        segment_group_index = EXCLUDED.segment_group_index,
        survey_group_index = EXCLUDED.survey_group_index,
        form_traveller_group_index = EXCLUDED.form_traveller_group_index,
        setting_out_group_index = EXCLUDED.setting_out_group_index,
        construction_deflection_group_index = EXCLUDED.construction_deflection_group_index,
        control_line_group_index = EXCLUDED.control_line_group_index,
        form_traveller_group_meta = EXCLUDED.form_traveller_group_meta
    `,
  )

  const submissionById = new Map<string, { lifecycle: "active" | "historical"; snapshot: SurveySnapshot }>()
  for (const [bcmKey, group] of Object.entries(surveys.byGroup)) {
    bump(counters, "surveyGroups")
    for (const [nodeId, node] of Object.entries(group.nodes)) {
      bump(counters, "surveyNodes")
      for (const snapshot of node.history) {
        submissionById.set(snapshot.id, { lifecycle: "historical", snapshot })
      }
      if (node.approved) {
        submissionById.set(node.approved.id, { lifecycle: "active", snapshot: node.approved })
      }
    }
  }

  for (const [id, entry] of submissionById) {
    const snapshot = entry.snapshot
    const submittedAt = parseIsoTimestamp(snapshot.submittedAt, `survey.${id}.submittedAt`)
    queries.push(
      txn`
        INSERT INTO survey_submissions (id, project_id, bcm_key, node_id, lifecycle, payload, submitted_at)
        VALUES (
          ${id},
          ${projectId},
          ${snapshot.bcmKey},
          ${snapshot.nodeId},
          ${entry.lifecycle},
          ${JSON.stringify(snapshot)}::jsonb,
          ${submittedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          project_id = EXCLUDED.project_id,
          bcm_key = EXCLUDED.bcm_key,
          node_id = EXCLUDED.node_id,
          lifecycle = EXCLUDED.lifecycle,
          payload = EXCLUDED.payload,
          submitted_at = EXCLUDED.submitted_at
      `,
    )
    bump(counters, "surveySubmissions")
  }

  for (const [bcmKey, group] of Object.entries(surveys.byGroup)) {
    queries.push(
      txn`INSERT INTO survey_groups (project_id, bcm_key, selected_node_id) VALUES (${projectId}, ${bcmKey}, ${group.selectedId || ""})
        ON CONFLICT (project_id, bcm_key) DO UPDATE SET selected_node_id = EXCLUDED.selected_node_id`,
    )
    for (const [nodeId, node] of Object.entries(group.nodes)) {
      const activeId = node.approved?.id ?? null
      queries.push(
        txn`
          INSERT INTO survey_nodes (project_id, bcm_key, node_id, draft, active_submission_id)
          VALUES (
            ${projectId}, ${bcmKey}, ${node.nodeId || nodeId},
            ${node.draft ? JSON.stringify(node.draft) : null}::jsonb,
            ${activeId}
          )
          ON CONFLICT (project_id, bcm_key, node_id) DO UPDATE SET
            draft = EXCLUDED.draft,
            active_submission_id = EXCLUDED.active_submission_id
        `,
      )
    }
  }

  const ftRecords = new Map<string, FtRecord>()
  for (const group of Object.values(formTraveller.byGroup)) {
    for (const node of Object.values(group.nodes)) {
      bump(counters, "formTravellerNodes")
      if (node.approved) ftRecords.set(node.approved.id, node.approved)
    }
  }

  for (const recordRow of ftRecords.values()) {
    const approvedAt = parseIsoTimestamp(recordRow.approvedAt, `ft.${recordRow.id}.approvedAt`)
    queries.push(
      txn`
        INSERT INTO form_traveller_records (
          id, project_id, package_name, bcm_key, existing_node_id, next_node_id, approved_at, payload
        )
        VALUES (
          ${recordRow.id}, ${projectId}, ${recordRow.packageName}, ${recordRow.bcmKey},
          ${recordRow.existingNodeId}, ${recordRow.nextNodeId}, ${approvedAt},
          ${JSON.stringify(recordRow)}::jsonb
        )
        ON CONFLICT (id) DO UPDATE SET
          project_id = EXCLUDED.project_id,
          package_name = EXCLUDED.package_name,
          bcm_key = EXCLUDED.bcm_key,
          existing_node_id = EXCLUDED.existing_node_id,
          next_node_id = EXCLUDED.next_node_id,
          approved_at = EXCLUDED.approved_at,
          payload = EXCLUDED.payload
      `,
    )
    bump(counters, "formTravellerRecords")
  }

  for (const [bcmKey, group] of Object.entries(formTraveller.byGroup)) {
    for (const [nodeId, node] of Object.entries(group.nodes)) {
      queries.push(
        txn`
          INSERT INTO form_traveller_nodes (project_id, bcm_key, node_id, draft, approved_record_id)
          VALUES (
            ${projectId}, ${bcmKey}, ${nodeId},
            ${node.draft ? JSON.stringify(node.draft) : null}::jsonb,
            ${node.approved?.id ?? null}
          )
          ON CONFLICT (project_id, bcm_key, node_id) DO UPDATE SET
            draft = EXCLUDED.draft,
            approved_record_id = EXCLUDED.approved_record_id
        `,
      )
    }
  }

  if (Object.prototype.hasOwnProperty.call(record, "bcBridgeApprovals")) {
    queries.push(txn`DELETE FROM bc_bridge_approvals WHERE project_id = ${projectId}`)
    for (const row of normalizeBcBridgeApprovals(record.bcBridgeApprovals)) {
      const approvedAt = parseIsoTimestamp(row.approvedAt, `bcBridge.${row.id}.approvedAt`, true)!
      const revokedAt = parseIsoTimestamp(row.revokedAt, `bcBridge.${row.id}.revokedAt`)
      queries.push(
        txn`
          INSERT INTO bc_bridge_approvals (
            id, project_id, package_name, bcm_key, bcm_label, status, approved_by, approved_by_name,
            approved_at, revoked_by, revoked_by_name, revoked_at
          )
          VALUES (
            ${row.id}, ${projectId}, ${row.packageName}, ${row.bcmKey}, ${row.bcmLabel}, ${row.status},
            ${row.approvedBy}, ${row.approvedByName}, ${approvedAt},
            ${row.revokedBy}, ${row.revokedByName}, ${revokedAt}
          )
        `,
      )
    }
  }

  const casting = normalizeCastingApprovals(record.castingApproval)
  for (const list of Object.values(casting.byScope)) {
    for (const row of list) {
      const approvedAt = parseIsoTimestamp(row.approvedAt, `casting.${row.id}.approvedAt`, true)!
      const cancelledAt = parseIsoTimestamp(row.cancelledAt, `casting.${row.id}.cancelledAt`)
      queries.push(
        txn`
          INSERT INTO casting_approvals (
            id, project_id, package_name, bcm_key, next_node_id, status, revision,
            approved_at, cancelled_at, approved_by, cancelled_by, cancellation_reason, payload
          )
          VALUES (
            ${row.id}, ${projectId}, ${row.packageName}, ${row.bcmKey}, ${row.nextNodeId},
            ${row.status}, ${row.revision}, ${approvedAt}, ${cancelledAt},
            ${row.approvedBy}, ${row.cancelledBy}, ${row.cancellationReason},
            ${JSON.stringify(castingPayload(row))}::jsonb
          )
          ON CONFLICT (id) DO UPDATE SET
            project_id = EXCLUDED.project_id,
            package_name = EXCLUDED.package_name,
            bcm_key = EXCLUDED.bcm_key,
            next_node_id = EXCLUDED.next_node_id,
            status = EXCLUDED.status,
            revision = EXCLUDED.revision,
            approved_at = EXCLUDED.approved_at,
            cancelled_at = EXCLUDED.cancelled_at,
            approved_by = EXCLUDED.approved_by,
            cancelled_by = EXCLUDED.cancelled_by,
            cancellation_reason = EXCLUDED.cancellation_reason,
            payload = EXCLUDED.payload
        `,
      )
      bump(counters, "castingApprovals")
    }
  }

  return queries
}

export async function persistProjectRecord(
  meta: ProjectMetadata,
  record: ProjectRecordLike,
  databaseUrl = readDatabaseUrl(),
) {
  const sql = createNeonSql(databaseUrl)
  if (!sql) throw new Error("DATABASE_URL is not configured.")
  await sql.transaction((txn) => buildProjectQueries(txn, meta, record, null))
}

export async function updateWorkspacePointer(input: {
  activeProjectId: string | null
  activeProjectName: string
  savedAt: string | null
  databaseUrl?: string | null
}) {
  const sql = createNeonSql(input.databaseUrl ?? readDatabaseUrl())
  if (!sql) throw new Error("DATABASE_URL is not configured.")
  const savedAt = input.savedAt ? parseIsoTimestamp(input.savedAt, "workspace.savedAt") : null
  await sql`
    INSERT INTO workspace_pointer (id, active_project_id, active_project_name, saved_at)
    VALUES (1, ${input.activeProjectId}, ${input.activeProjectName}, ${savedAt})
    ON CONFLICT (id) DO UPDATE SET
      active_project_id = EXCLUDED.active_project_id,
      active_project_name = EXCLUDED.active_project_name,
      saved_at = EXCLUDED.saved_at
  `
}