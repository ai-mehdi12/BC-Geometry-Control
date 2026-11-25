import { connection } from "next/server"
import {
  activeProjectRecord,
  createEmptyProject,
  ensureProjectRegistry,
  listProjectMetadata,
  readProjectRecord,
  saveProjectById,
  writeSharedRecord,
} from "@/lib/storage/shared-file"

export async function GET(request: Request) {
  await connection()
  const ensured = ensureProjectRegistry()
  const url = new URL(request.url)
  if (url.searchParams.get("list") === "1") {
    return Response.json({ projects: listProjectMetadata() }, { headers: { "Cache-Control": "no-store" } })
  }
  const id = url.searchParams.get("id")
  if (id) {
    const opened = readProjectRecord(id)
    if (!opened) return Response.json({ record: null }, { status: 404, headers: { "Cache-Control": "no-store" } })
    return Response.json(
      { activeId: id, savedAt: opened.savedAt, record: opened.record },
      { headers: { "Cache-Control": "no-store" } },
    )
  }
  const current = activeProjectRecord(ensured.store)
  if (!current) return Response.json({ record: null }, { status: 404, headers: { "Cache-Control": "no-store" } })
  return Response.json(
    { active: ensured.store.active, activeId: ensured.store.activeId, savedAt: current.savedAt, record: current.record },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function POST(request: Request) {
  await connection()
  ensureProjectRegistry()
  const record = await request.json()
  if (record?.action === "create") {
    const created = createEmptyProject(String(record.name || ""), String(record.packageName || ""))
    if (!created.ok) return Response.json(created, { status: 400, headers: { "Cache-Control": "no-store" } })
    return Response.json(created, { headers: { "Cache-Control": "no-store" } })
  }
  const saved = record?.projectId ? saveProjectById(record) : writeSharedRecord(record)
  if (!saved.ok) return Response.json(saved, { status: 409, headers: { "Cache-Control": "no-store" } })
  return Response.json(saved, { headers: { "Cache-Control": "no-store" } })
}
