/** Normalize persisted ISO timestamps for round-trip equality checks. */
export function isoTimestampString(value: unknown): string {
  if (value == null) return ""
  if (value instanceof Date) return value.toISOString()
  const text = String(value).trim()
  if (!text) return ""
  const ms = Date.parse(text)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : text
}

export function isoTimestampOrNull(value: unknown): string | null {
  const text = isoTimestampString(value)
  return text ? text : null
}