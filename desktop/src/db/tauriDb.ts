import { invoke } from '@tauri-apps/api/core'
import Database from '@tauri-apps/plugin-sql'
import { type BatchResult, type Db, SCHEMA_VERSION } from './types'

/** Must match `DB_URL` in `src-tauri/src/db.rs`. */
const DB_URL = 'sqlite:addedtime.db'

// Tauri rejects with plain strings.
const rethrow = (e: unknown): never => {
  throw e instanceof Error ? e : new Error(String(e))
}

async function load(): Promise<Db> {
  const sqlite = await Database.load(DB_URL)
  const [{ version }] = await sqlite.select<{ version: number | null }[]>(
    'SELECT max(version) AS version FROM _sqlx_migrations WHERE success = 1',
  )
  if (version !== SCHEMA_VERSION)
    throw new Error(
      `This database is at version ${version ?? 'none'}, but the app needs version ${SCHEMA_VERSION}.`,
    )

  return {
    select: (sql, params = []) =>
      sqlite.select<never[]>(sql, params.map((p) => (typeof p === 'boolean' ? Number(p) : p))).catch(rethrow),
    batch: (statements) => invoke<BatchResult[]>('db_batch', { statements }).catch(rethrow),
  }
}

let opened: Promise<Db> | undefined

/**
 * Opens the database once per page, and remembers a failure too. The SQL plugin
 * discards its migration list before running it, so a second attempt after a
 * failed migration opens an unmigrated database. Reloading the page is such an
 * attempt, which is why `load` also checks the version.
 */
export function openDb(): Promise<Db> {
  opened ??= load().catch(rethrow)
  return opened
}
