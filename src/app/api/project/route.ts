import { connection } from "next/server"
import {
  applyBcBridgeCommand,
  controlLineReadyForApproval,
  downstreamWriteBlock,
  withStoredBcBridgeApprovals,
} from "@/lib/bc-bridge-approval"
import { applyBcmVisibilityCommand, withStoredBcmVisibility } from "@/lib/bcm-visibility"
import { authorizeProjectMutation } from "@/lib/auth/project-mutation"
import { forbidden, jsonResponse, unauthorized } from "@/lib/auth/http"
import { readSessionToken, sessionUserFromRequest } from "@/lib/auth/request-auth"
import type { SessionUser } from "@/lib/auth/types"
import { methodBDeflectionReference } from "@/lib/construction-deflection"
import { ftSequenceWriteBlock } from "@/lib/ft-segment-status"
import { applySaved, bcmKeyForIndex, freshState, picture } from "@/lib/model"
import { getProjectStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"
import type { SavedProjectRecord } from "@/lib/storage/project-store"

function savedControlLineReady(record: SavedProjectRecord, bcmKey: string) {
  const state = applySaved(record, freshState())
  if (!state?.projectId) return { ok: false as const, message: "Save the project before approving the BC Bridge." }
  const view = picture(state)
  let index = -1
  for (let group = 0; group <= view.maxStart && view.laid.piers.length; group++) {
    if (bcmKeyForIndex(view.laid.piers, group) === bcmKey) index = group
  }
  if (index < 0) return { ok: false as const, message: "Select a BCM before approving the BC Bridge." }
  const reference = methodBDeflectionReference(state, index)
  return controlLineReadyForApproval({
    nodeIds: reference.ids,
    savedGroup: state.controlLine?.byGroup?.[bcmKey],
    draftMatchesSaved: true,
    preparationSaved: true,
  })
}

async function bcmVisibilityResponse(
  store: ReturnType<typeof getProjectStore>,
  actor: SessionUser | null,
  previous: SavedProjectRecord | null | undefined,
  record: SavedProjectRecord,
) {
  if (!actor) return unauthorized()
  if (!previous) return jsonResponse({ ok: false, message: "Save the project before changing BCM visibility." }, 400)
  const decision = applyBcmVisibilityCommand({
    action: record.action === "restore-bcm" ? "restore" : "hide",
    role: actor.role,
    actorId: actor.id,
    actorName: actor.fullName || actor.username,
    record: previous,
    bcmKey: String(record.bcmKey || "").trim(),
    bcmLabel: String(record.bcmLabel || "").trim(),
    now: new Date().toISOString(),
  })
  if (!decision.ok) return decision.status === 403 ? forbidden(decision.message) : jsonResponse({ ok: false, message: decision.message }, 400)
  const changed = decision.visibility.find((row) => row.bcmKey === String(record.bcmKey || "").trim())
  if (!changed) return jsonResponse({ ok: true, visibility: decision.visibility })
  const saved = await store.saveBcmVisibility(changed)
  if (!saved.ok) return jsonResponse(saved, 409)
  return jsonResponse({ ok: true, visibility: saved.visibility })
}

async function bcBridgeResponse(
  store: ReturnType<typeof getProjectStore>,
  actor: SessionUser | null,
  previous: SavedProjectRecord | null | undefined,
  record: SavedProjectRecord,
) {
  if (!actor) return unauthorized()
  if (!previous) return jsonResponse({ ok: false, message: "Save the project before approving the BC Bridge." }, 400)
  const bcmKey = String(record.bcmKey || "").trim()
  const decision = applyBcBridgeCommand({
    action: record.action === "revoke-bc-bridge" ? "revoke" : "approve",
    role: actor.role,
    actorId: actor.id,
    actorName: actor.fullName || actor.username,
    record: previous,
    bcmKey,
    bcmLabel: String(record.bcmLabel || "").trim(),
    now: new Date().toISOString(),
    ready: savedControlLineReady(previous, bcmKey),
  })
  if (!decision.ok) return decision.status === 403 ? forbidden(decision.message) : jsonResponse({ ok: false, message: decision.message }, 400)
  const saved = await store.saveProjectById(decision.record as SavedProjectRecord)
  if (!saved.ok) return jsonResponse(saved, 409)
  const opened = await store.readProjectRecord(String(previous.projectId || ""))
  return jsonResponse({ ...saved, record: opened?.record || decision.record })
}

function persistenceErrorResponse(error: unknown) {
  if (error instanceof PersistenceUnavailableError) {
    return jsonResponse({ ok: false, message: error.message }, 503)
  }
  const message = error instanceof Error ? error.message : "Database request failed."
  return jsonResponse({ ok: false, message }, 503)
}

export async function GET(request: Request) {
  await connection()
  try {
    if (!readSessionToken(request)) return unauthorized()
    const store = getProjectStore()
    const url = new URL(request.url)
    const savedAtOnly = url.searchParams.get("savedAt") === "1"
    const [actor, ensured] = await Promise.all([sessionUserFromRequest(request), store.ensureProjectRegistry()])
    if (!actor) return unauthorized()
    if (url.searchParams.get("list") === "1") {
      return Response.json({ projects: ensured.store.registry }, { headers: { "Cache-Control": "no-store" } })
    }
    if (url.searchParams.get("bcBridge") === "1") {
      const scopes = await store.listDownstreamScopes()
      return Response.json({ scopes }, { headers: { "Cache-Control": "no-store" } })
    }
    const id = url.searchParams.get("id")
    if (savedAtOnly) {
      const savedAt = ensured.store.registry.find((item) => item.id === (id || ensured.store.activeId))?.updatedAt || ""
      return Response.json({ savedAt }, { headers: { "Cache-Control": "no-store" } })
    }
    if (id) {
      const opened = await store.readProjectRecord(id)
      if (!opened) return Response.json({ record: null }, { status: 404, headers: { "Cache-Control": "no-store" } })
      return Response.json(
        { activeId: id, savedAt: opened.savedAt, record: opened.record },
        { headers: { "Cache-Control": "no-store" } },
      )
    }
    const current = await store.activeProjectRecord(ensured.store)
    if (!current) return Response.json({ record: null }, { status: 404, headers: { "Cache-Control": "no-store" } })
    return Response.json(
      {
        active: ensured.store.active,
        activeId: ensured.store.activeId,
        savedAt: current.savedAt,
        record: current.record,
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    return persistenceErrorResponse(error)
  }
}

export async function POST(request: Request) {
  await connection()
  try {
    if (!readSessionToken(request)) return unauthorized()
    const store = getProjectStore()
    const record = await request.json()
    const projectId = String(record?.projectId || "").trim()
    const [actor, ensured] = await Promise.all([sessionUserFromRequest(request), store.ensureProjectRegistry()])
    if (!actor) return unauthorized()
    if (record?.action === "create") {
      const allowed = authorizeProjectMutation(actor, { action: "create" })
      if (!allowed.ok) return forbidden(allowed.message)
      const created = await store.createEmptyProject(String(record.name || ""), String(record.packageName || ""))
      if (!created.ok) return jsonResponse(created, 400)
      return jsonResponse(created)
    }
    const previous = projectId
      ? (await store.readProjectRecord(projectId))?.record
      : (await store.activeProjectRecord(ensured.store))?.record
    if (record?.action === "approve-bc-bridge" || record?.action === "revoke-bc-bridge") {
      return bcBridgeResponse(store, actor, previous, record)
    }
    if (record?.action === "hide-bcm" || record?.action === "restore-bcm") {
      return bcmVisibilityResponse(store, actor, previous, record)
    }
    const next = withStoredBcmVisibility(previous, withStoredBcBridgeApprovals(previous, record)) as SavedProjectRecord
    const downstream = downstreamWriteBlock(previous, next)
    if (downstream) return forbidden(downstream)
    const previousState = previous ? applySaved(previous, freshState()) : null
    const nextState = applySaved(next, freshState())
    if (previousState && nextState) {
      const sequence = ftSequenceWriteBlock(previousState, nextState)
      if (sequence) return forbidden(sequence)
    }
    const allowed = authorizeProjectMutation(actor, { previous, next })
    if (!allowed.ok) return allowed.status === 401 ? unauthorized(allowed.message) : forbidden(allowed.message)
    const saved = next?.projectId ? await store.saveProjectById(next) : await store.writeSharedRecord(next)
    if (!saved.ok) return jsonResponse(saved, 409)
    return jsonResponse(saved)
  } catch (error) {
    return persistenceErrorResponse(error)
  }
}