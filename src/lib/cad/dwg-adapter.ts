/**
 * Replaceable DWG reader. The app loads @mlightcad/libredwg-web (GPL-3.0)
 * in the browser only. Tests can substitute another engine with setDwgEngineFactory.
 * A closed-source commercial release needs a separate license review before shipping this reader.
 */
export type DwgEngine = {
  dwg_write_dxf(fileContent: ArrayBuffer): Uint8Array | null
  dwg_read_data(fileContent: ArrayBuffer, fileType: number): number | undefined
  convert(data: number): { entities?: unknown[] }
  dwg_free(data: number): void
}

type Factory = () => Promise<DwgEngine>

let factory: Factory | null = null

export function setDwgEngineFactory(next: Factory | null) {
  factory = next
}

export async function openLibreDwg(): Promise<DwgEngine> {
  if (factory) return factory()
  if (typeof window === "undefined") {
    throw new Error("DWG reading runs in the browser only.")
  }
  const { LibreDwg } = await import("@mlightcad/libredwg-web")
  return LibreDwg.create("/wasm")
}
