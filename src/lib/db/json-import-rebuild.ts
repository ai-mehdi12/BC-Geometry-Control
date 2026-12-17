import { normalizeBcBridgeApprovals, type BcBridgeApproval } from "../bc-bridge-approval"
import { normalizeBcmVisibility, type BcmVisibility } from "../bcm-visibility"
import { castingScopeKey, defaultCastingApprovals, type CastingApproval } from "../casting-approval"
import { defaultFormTraveller, type FtRecord, type FtState } from "../form-traveller"
import { defaultSurveyState, type SurveySnapshot, type SurveyState } from "../survey-submission"
import { createNeonSql, readDatabaseUrl } from "./neon-sql"
import { isoTimestampString } from "./timestamps"
import type { ProjectRecordLike } from "./json-import-load"

function withGroupIndex(value: unknown, group: number) {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {}
  return {
    ...raw,
    group,
    byGroup: raw.byGroup && typeof raw.byGroup === "object" ? raw.byGroup : {},
  }
}

type EngineeringRow = {
  project_id: string
  info: unknown
  horizontal: unknown
  vertical: unknown
  show_circles: boolean
  span: unknown
  segment: unknown
  construction_deflection: unknown
  control_line: unknown
  setting_out: unknown
  applied: unknown | null
}

export async function rebuildProjectRecordFromDb(
  projectId: string,
  databaseUrl = readDatabaseUrl(),
): Promise<ProjectRecordLike | null> {
  const sql = createNeonSql(databaseUrl)
  if (!sql) return null

  const [engineeringRows, uiRows, surveyGroups, surveySubmissions, surveyNodes, formTravellerNodes, formTravellerRecords, castingRows, bridgeRows, visibilityRows] = await Promise.all([
    sql`SELECT * FROM project_engineering WHERE project_id = ${projectId}`,
    sql`SELECT * FROM project_ui_selection WHERE project_id = ${projectId}`,
    sql`SELECT bcm_key, selected_node_id FROM survey_groups WHERE project_id = ${projectId}`,
    sql`SELECT id, bcm_key, node_id, lifecycle, payload FROM survey_submissions WHERE project_id = ${projectId}`,
    sql`SELECT bcm_key, node_id, draft, active_submission_id FROM survey_nodes WHERE project_id = ${projectId}`,
    sql`SELECT bcm_key, node_id, draft, approved_record_id FROM form_traveller_nodes WHERE project_id = ${projectId}`,
    sql`SELECT id, payload FROM form_traveller_records WHERE project_id = ${projectId}`,
    sql`SELECT * FROM casting_approvals WHERE project_id = ${projectId} ORDER BY revision ASC, approved_at ASC`,
    sql`SELECT * FROM bc_bridge_approvals WHERE project_id = ${projectId} ORDER BY approved_at ASC`,
    sql`SELECT * FROM bcm_downstream_visibility WHERE project_id = ${projectId} ORDER BY hidden_at ASC`,
  ])
  if (!engineeringRows.length) return null
  const engineering = engineeringRows[0] as EngineeringRow

  const ui = uiRows[0] as
    | {
        segment_group_index: number
        survey_group_index: number
        form_traveller_group_index: number
        setting_out_group_index: number
        construction_deflection_group_index: number
        control_line_group_index: number
        form_traveller_group_meta?: Record<string, { selectedNextId?: string }>
      }
    | undefined

  const segment = withGroupIndex(engineering.segment, ui?.segment_group_index ?? 0)
  const constructionDeflection = withGroupIndex(engineering.construction_deflection, ui?.construction_deflection_group_index ?? 0)
  const controlLine = withGroupIndex(engineering.control_line, ui?.control_line_group_index ?? 0)
  const settingOut = withGroupIndex(engineering.setting_out, ui?.setting_out_group_index ?? 0)

  const surveys = rebuildSurveys(surveyGroups, surveySubmissions, surveyNodes, ui?.survey_group_index ?? 0)
  const formTraveller = rebuildFormTraveller(
    formTravellerNodes,
    formTravellerRecords,
    ui?.form_traveller_group_index ?? 0,
    ui?.form_traveller_group_meta || {},
  )
  const castingApproval = rebuildCastingApprovals(castingRows)

  return {
    projectId,
    info: engineering.info,
    horizontal: engineering.horizontal,
    vertical: engineering.vertical,
    showCircles: engineering.show_circles,
    span: engineering.span,
    segment,
    constructionDeflection,
    controlLine,
    settingOut,
    surveys,
    formTraveller,
    castingApproval,
    bcBridgeApprovals: rebuildBcBridgeApprovals(bridgeRows, engineering.info),
    bcmVisibility: rebuildBcmVisibility(visibilityRows, engineering.info),
    applied: engineering.applied,
  }
}

function rebuildSurveys(
  groups: Record<string, unknown>[],
  submissions: Record<string, unknown>[],
  nodes: Record<string, unknown>[],
  groupIndex: number,
): SurveyState {
  if (!groups.length) return { ...defaultSurveyState(), group: groupIndex }

  const bySubmission = new Map<string, SurveySnapshot>()
  const byNodeHistory = new Map<string, SurveySnapshot[]>()
  for (const row of submissions) {
    const snapshot = row.payload as SurveySnapshot
    const key = `${row.bcm_key as string}\u0000${row.node_id as string}`
    if (row.lifecycle === "historical") {
      const list = byNodeHistory.get(key) || []
      list.push(snapshot)
      byNodeHistory.set(key, list)
    } else if (row.lifecycle === "active") {
      bySubmission.set(row.id as string, snapshot)
    }
  }

  const byGroup: SurveyState["byGroup"] = {}
  for (const group of groups) {
    const bcmKey = String(group.bcm_key)
    const nodeMap: SurveyState["byGroup"][string]["nodes"] = {}
    for (const nodeRow of nodes.filter((row) => row.bcm_key === bcmKey)) {
      const nodeId = String(nodeRow.node_id)
      const key = `${bcmKey}\u0000${nodeId}`
      const activeId = nodeRow.active_submission_id ? String(nodeRow.active_submission_id) : ""
      const approved = activeId ? bySubmission.get(activeId) || null : null
      nodeMap[nodeId] = {
        nodeId,
        draft: (nodeRow.draft as SurveyState["byGroup"][string]["nodes"][string]["draft"]) ?? null,
        approved,
        history: byNodeHistory.get(key) || [],
      }
    }
    byGroup[bcmKey] = { selectedId: String(group.selected_node_id || ""), nodes: nodeMap }
  }

  return { group: groupIndex, byGroup }
}

function rebuildFormTraveller(
  nodes: Record<string, unknown>[],
  records: Record<string, unknown>[],
  groupIndex: number,
  meta: Record<string, { selectedNextId?: string }>,
): FtState {
  if (!nodes.length) return { ...defaultFormTraveller(), group: groupIndex }
  const byRecord = new Map(records.map((row) => [String(row.id), row.payload as FtRecord]))

  const byGroup: FtState["byGroup"] = {}
  for (const row of nodes) {
    const bcmKey = String(row.bcm_key)
    const nodeId = String(row.node_id)
    if (!byGroup[bcmKey]) {
      byGroup[bcmKey] = { selectedNextId: String(meta[bcmKey]?.selectedNextId || ""), nodes: {} }
    }
    const approvedId = row.approved_record_id ? String(row.approved_record_id) : ""
    byGroup[bcmKey].nodes[nodeId] = {
      draft: row.draft as FtState["byGroup"][string]["nodes"][string]["draft"],
      approved: approvedId ? byRecord.get(approvedId) || null : null,
    }
  }

  for (const bcmKey of Object.keys(meta)) {
    if (!byGroup[bcmKey]) byGroup[bcmKey] = { selectedNextId: String(meta[bcmKey]?.selectedNextId || ""), nodes: {} }
  }

  return { group: groupIndex, byGroup }
}

function rebuildBcmVisibility(rows: Record<string, unknown>[], info: unknown): BcmVisibility[] {
  const projectName = String((info as { projectName?: string } | null)?.projectName || "")
  return normalizeBcmVisibility(
    rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      projectName,
      packageName: String(row.package_name),
      bcmKey: String(row.bcm_key),
      bcmLabel: String(row.bcm_label || ""),
      hidden: Boolean(row.hidden),
      hiddenBy: String(row.hidden_by || ""),
      hiddenByName: String(row.hidden_by_name || ""),
      hiddenAt: isoTimestampString(row.hidden_at),
      restoredBy: String(row.restored_by || ""),
      restoredByName: String(row.restored_by_name || ""),
      restoredAt: isoTimestampString(row.restored_at),
    })),
  )
}

function rebuildBcBridgeApprovals(rows: Record<string, unknown>[], info: unknown): BcBridgeApproval[] {
  const projectName = String((info as { projectName?: string } | null)?.projectName || "")
  return normalizeBcBridgeApprovals(
    rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      projectName,
      packageName: String(row.package_name),
      bcmKey: String(row.bcm_key),
      bcmLabel: String(row.bcm_label || ""),
      status: row.status,
      approvedBy: String(row.approved_by || ""),
      approvedByName: String(row.approved_by_name || ""),
      approvedAt: isoTimestampString(row.approved_at),
      revokedBy: String(row.revoked_by || ""),
      revokedByName: String(row.revoked_by_name || ""),
      revokedAt: isoTimestampString(row.revoked_at),
    })),
  )
}

function rebuildCastingApprovals(rows: Record<string, unknown>[]) {
  if (!rows.length) return defaultCastingApprovals()

  const byScope: Record<string, CastingApproval[]> = {}
  for (const row of rows) {
    const payload = row.payload as Record<string, unknown>
    const approval: CastingApproval = {
      id: String(row.id),
      projectId: String(row.project_id),
      projectName: String(payload.projectName || ""),
      packageName: String(row.package_name),
      bcmKey: String(row.bcm_key),
      bcmLabel: String(payload.bcmLabel || ""),
      existingNodeId: String(payload.existingNodeId || ""),
      existingLabel: String(payload.existingLabel || ""),
      nextNodeId: String(row.next_node_id),
      nextLabel: String(payload.nextLabel || ""),
      surveyRecordId: String(payload.surveyRecordId || ""),
      stageName: String(payload.stageName || ""),
      surveyStageId: String(payload.surveyStageId || ""),
      surveyStageName: String(payload.surveyStageName || ""),
      surveyedOn: String(payload.surveyedOn || ""),
      sourceRecordId: String(payload.sourceRecordId || ""),
      settingOutZ: payload.settingOutZ as CastingApproval["settingOutZ"],
      settingOutY: payload.settingOutY as CastingApproval["settingOutY"],
      siteZ: payload.siteZ as CastingApproval["siteZ"],
      siteY: payload.siteY as CastingApproval["siteY"],
      wetConcreteZ: payload.wetConcreteZ as CastingApproval["wetConcreteZ"],
      targetZ: payload.targetZ as CastingApproval["targetZ"],
      targetY: payload.targetY as CastingApproval["targetY"],
      history: payload.history as CastingApproval["history"],
      revision: Number(row.revision),
      status: row.status as CastingApproval["status"],
      approvedAt: isoTimestampString(row.approved_at),
      approvedBy: String(row.approved_by || ""),
      cancelledAt: isoTimestampString(row.cancelled_at),
      cancelledBy: String(row.cancelled_by || ""),
      cancellationReason: String(row.cancellation_reason || ""),
      formSetting: (payload.formSetting as CastingApproval["formSetting"]) ?? null,
    }
    const scopeKey = castingScopeKey(approval.projectId, approval.packageName, approval.bcmKey, approval.nextNodeId)
    if (!byScope[scopeKey]) byScope[scopeKey] = []
    byScope[scopeKey].push(approval)
  }

  return { byScope }
}