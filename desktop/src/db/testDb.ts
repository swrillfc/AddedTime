import type { SQLInputValue } from 'node:sqlite'
import type { BatchResult, Db, Param } from './types'

const migrations = import.meta.glob<string>('../../src-tauri/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** For tests only: the real schema in Node's SQLite, behaving like run_batch in Rust. */
export function createTestDb(): Db {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') // hidden from Vite's bundler
  const sqlite = new DatabaseSync(':memory:')
  for (const file of Object.keys(migrations).sort()) sqlite.exec(migrations[file])

  // The plugin's select binds every number as a float; run_batch keeps integers.
  const read = (params: Param[]) => params.map((p) => (typeof p === 'boolean' ? Number(p) : p) as SQLInputValue)
  const write = (params: Param[], results: BatchResult[], added: boolean[]): SQLInputValue[] =>
    params.map((p, j) => {
      if (p !== null && typeof p === 'object' && !added[p.$ref])
        throw new Error(`param ${j}: $ref names a statement that added no row`)
      const value = p !== null && typeof p === 'object' ? results[p.$ref].lastInsertId : p
      return typeof value === 'boolean' || Number.isInteger(value) ? BigInt(value as number) : (value as SQLInputValue)
    })

  return {
    async select<T>(sql: string, params: Param[] = []) {
      return sqlite.prepare(sql).all(...read(params)).map((row) => ({ ...row }) as T)
    },
    async batch(statements) {
      const results: BatchResult[] = []
      const added: boolean[] = []
      sqlite.exec('BEGIN IMMEDIATE')
      try {
        statements.forEach(({ sql, params }, i) => {
          try {
            const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...write(params, results, added))
            added.push(/^\s*insert/i.test(sql) && Number(changes) > 0)
            results.push({ rowsAffected: Number(changes), lastInsertId: Number(lastInsertRowid) })
          } catch (e) {
            const { message } = e as Error
            throw new Error(`statement ${i}${message.startsWith('param ') ? ', ' : ': '}${message}`)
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
