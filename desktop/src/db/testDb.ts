import type { SQLInputValue } from 'node:sqlite'
import initSql from '../../src-tauri/migrations/0001_init.sql?raw'
import type { BatchResult, Db, Param } from './types'

/** For tests only: the real schema in Node's SQLite, behaving like run_batch in Rust. */
export function createTestDb(): Db {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') // hidden from Vite's bundler
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(initSql)

  const bind = (params: Param[], results: BatchResult[] = []): SQLInputValue[] =>
    params.map((p) => {
      if (typeof p === 'boolean') return Number(p)
      if (p !== null && typeof p === 'object') return results[p.$ref].lastInsertId
      return p
    })

  return {
    async select<T>(sql: string, params: Param[] = []) {
      return sqlite.prepare(sql).all(...bind(params)).map((row) => ({ ...row }) as T)
    },
    async batch(statements) {
      const results: BatchResult[] = []
      sqlite.exec('BEGIN IMMEDIATE')
      try {
        statements.forEach(({ sql, params }, i) => {
          try {
            const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...bind(params, results))
            results.push({ rowsAffected: Number(changes), lastInsertId: Number(lastInsertRowid) })
          } catch (e) {
            throw new Error(`statement ${i}: ${(e as Error).message}`)
          }
        })
        sqlite.exec('COMMIT')
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
      return results
    },
  }
}
