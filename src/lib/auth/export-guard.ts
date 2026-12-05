import type { ExportKind } from "./permissions"

/** Client-side exports call the server first so direct UI bypass still requires an authorized session. */
export async function guardExport(kind: ExportKind, run: () => void | Promise<void>) {
  const { authorizeExport } = await import("./client")
  const allowed = await authorizeExport(kind)
  if (!allowed.ok) throw new Error(allowed.message)
  await run()
}