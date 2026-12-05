import {
  canonicalEngineeringRecordJson,
  type ProjectRecordLike,
} from "../db/json-import-canonical"

/** Strips survey payloads so supervisor-only project fields can be compared on the server. */
export function projectBodyWithoutSurveys(record: unknown) {
  if (!record || typeof record !== "object") return record
  const copy = { ...(record as Record<string, unknown>) }
  delete copy.surveys
  return copy
}

export function isSurveyOnlyProjectMutation(previous: unknown, next: unknown) {
  const left = canonicalEngineeringRecordJson((previous || {}) as ProjectRecordLike)
  const right = canonicalEngineeringRecordJson((next || {}) as ProjectRecordLike)
  return left === right
}