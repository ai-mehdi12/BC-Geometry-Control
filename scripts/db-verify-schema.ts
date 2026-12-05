import { verifyExpectedSchema } from "../src/lib/db/verify-schema"

async function main() {
  const result = await verifyExpectedSchema()
  if (!result.ok) {
    console.error(result.message)
    if (result.missingTables?.length) console.error(`Missing tables: ${result.missingTables.join(", ")}`)
    if (result.missingIndexes?.length) console.error(`Missing indexes: ${result.missingIndexes.join(", ")}`)
    process.exit(1)
  }
  console.log("Schema verification succeeded.")
  console.log(`Tables: ${result.tables.join(", ")}`)
  console.log(`Partial unique indexes: ${result.indexes.join(", ")}`)
}

void main()