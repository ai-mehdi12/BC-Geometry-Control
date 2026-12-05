import { EXPECTED_PARTIAL_UNIQUE_INDEXES, EXPECTED_SCHEMA_TABLES } from "./schema-catalog"
import { verifySchemaObjects } from "./migrate-sql"
import { readDatabaseUrl } from "./neon-sql"

export type SchemaVerifyResult =
  | { ok: true; tables: string[]; indexes: string[] }
  | { ok: false; message: string; missingTables?: string[]; missingIndexes?: string[] }

export async function verifyExpectedSchema(databaseUrl = readDatabaseUrl()): Promise<SchemaVerifyResult> {
  const catalog = await verifySchemaObjects(databaseUrl)
  if (!catalog.ok) return catalog

  const missingTables = EXPECTED_SCHEMA_TABLES.filter((name) => !catalog.tables.has(name))
  const missingIndexes = EXPECTED_PARTIAL_UNIQUE_INDEXES.filter((name) => !catalog.indexes.has(name))

  if (missingTables.length || missingIndexes.length) {
    return {
      ok: false,
      message: "Schema verification failed.",
      missingTables,
      missingIndexes,
    }
  }

  if (!catalog.tables.has("schema_migrations")) {
    return { ok: false, message: "schema_migrations table is missing." }
  }

  return {
    ok: true,
    tables: [...EXPECTED_SCHEMA_TABLES, "schema_migrations"],
    indexes: [...EXPECTED_PARTIAL_UNIQUE_INDEXES],
  }
}