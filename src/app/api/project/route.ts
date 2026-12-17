import { connection } from "next/server"
import { authorizeProjectMutation } from "@/lib/auth/project-mutation"
import { forbidden, jsonResponse, unauthorized } from "@/lib/auth/http"
import { readSessionToken, sessionUserFromRequest } from "@/lib/auth/request-auth"
import { getProjectStore } from "@/lib/storage/get-stores"
import { PersistenceUnavailableError } from "@/lib/storage/persistence-guard"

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
    const previous = projectId
      ? (await store.readProjectRecord(projectId))?.record
      : (await store.activeProjectRecord(ensured.store))?.record
    const allowed = authorizeProjectMutation(actor, {
      action: record?.action === "create" ? "create" : undefined,
      previous,
      next: record,
    })
    if (!allowed.ok) return allowed.status === 401 ? unauthorized(allowed.message) : forbidden(allowed.message)
    if (record?.action === "create") {
      const created = await store.createEmptyProject(String(record.name || ""), String(record.packageName || ""))
      if (!created.ok) return jsonResponse(created, 400)
      return jsonResponse(created)
    }
    const saved = record?.projectId ? await store.saveProjectById(record) : await store.writeSharedRecord(record)
    if (!saved.ok) return jsonResponse(saved, 409)
    return jsonResponse(saved)
  } catch (error) {
    return persistenceErrorResponse(error)
  }
}