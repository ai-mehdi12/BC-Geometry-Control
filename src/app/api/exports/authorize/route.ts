import { connection } from "next/server"
import { canExport, type ExportKind } from "@/lib/auth/permissions"
import { forbidden, jsonResponse, unauthorized } from "@/lib/auth/http"
import { sessionUserFromRequest } from "@/lib/auth/request-auth"

const EXPORT_KINDS = new Set<ExportKind>([
  "survey-fabrication-status",
  "survey-form-setting-sheet",
  "setting-out-report",
  "segment-plan-dxf",
  "ft-casting-pdf",
])

export async function POST(request: Request) {
  await connection()
  const actor = await sessionUserFromRequest(request)
  if (!actor) return unauthorized()
  const body = await request.json().catch(() => ({}))
  const kind = String(body.kind || "") as ExportKind
  if (!EXPORT_KINDS.has(kind)) return jsonResponse({ ok: false, message: "Unknown export type." }, 400)
  if (!canExport(kind, actor.role)) return forbidden("Your role cannot download this export.")
  return jsonResponse({ ok: true, kind, role: actor.role })
}