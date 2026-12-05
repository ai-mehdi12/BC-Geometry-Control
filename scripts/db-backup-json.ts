import { backupJsonPersistence } from "../src/lib/db/json-backup"

const result = backupJsonPersistence()
if (!result.ok) {
  console.error(result.message)
  process.exit(1)
}
console.log(`JSON backup written to ${result.directory}`)
console.log(`Copied: ${result.copied.join(", ")}`)