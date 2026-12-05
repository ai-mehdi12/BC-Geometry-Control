export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } })
}

export function unauthorized(message = "Sign in to continue.") {
  return jsonResponse({ ok: false, message }, 401)
}

export function forbidden(message = "You do not have permission for that action.") {
  return jsonResponse({ ok: false, message }, 403)
}