import { canCreateProjects, canExport, type ExportKind } from "./permissions"
import { isSurveyOnlyProjectMutation } from "./project-save-guard"
import type { UserRole } from "./roles"
import type { SessionUser } from "./types"

export function authorizeProjectMutation(
  actor: SessionUser | null,
  input: { action?: string; previous?: unknown; next?: unknown },
): { ok: true } | { ok: false; status: 401 | 403; message: string } {
  if (!actor) return { ok: false, status: 401, message: "Sign in to continue." }
  const role = actor.role
  if (input.action === "create") {
    if (!canCreateProjects(role)) return { ok: false, status: 403, message: "Only a Supervisor can create projects." }
    return { ok: true }
  }
  if (role === "VIEWER") return { ok: false, status: 403, message: "Viewer accounts cannot change saved project data." }
  if (role === "SURVEYOR") {
    if (!input.previous) return { ok: false, status: 403, message: "Survey saves must update an existing saved project." }
    if (!isSurveyOnlyProjectMutation(input.previous, input.next)) {
      return { ok: false, status: 403, message: "Surveyor accounts may save survey submission data only." }
    }
  }
  return { ok: true }
}

export function authorizeExportForRole(role: UserRole, kind: ExportKind) {
  if (!canExport(kind, role)) return { ok: false as const, status: 403 as const, message: "Your role cannot download this export." }
  return { ok: true as const }
}