import { invoke } from '@tauri-apps/api/core'
import Database from '@tauri-apps/plugin-sql'
import type { BatchResult, Db } from './types'

/** Must match `DB_URL` in `src-tauri/src/db.rs`. */
const DB_URL = 'sqlite:addedtime.db'

// Tauri rejects with plain strings.
const rethrow = (e: unknown): never => {
  throw e instanceof Error ? e : new Error(String(e))
}

let opened: Promise<Db> | undefined

/**
 * Opens the database once per page, and remembers a failure too. The SQL plugin
 * discards its migration list before running it, so a second attempt after a
 * failed migration would open an unmigrated database and appear to work.
 */
export function openDb(): Promise<Db> {
  opened ??= Database.load(DB_URL).then(
    (sqlite): Db => ({
      select: (sql, params = []) =>
        sqlite.select<never[]>(sql, params.map((p) => (typeof p === 'boolean' ? Number(p) : p))).catch(rethrow),
      batch: (statements) => invoke<BatchResult[]>('db_batch', { statements }).catch(rethrow),
    }),
    rethrow,
  )
  return opened
}
