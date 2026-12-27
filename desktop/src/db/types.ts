/** The newest migration in `src-tauri/migrations`. */
export const SCHEMA_VERSION = 3

/** `{ $ref: n }` is the row id inserted by statement `n` of the same batch. */
export type Param = string | number | boolean | null | { $ref: number }
export type Statement = { sql: string; params: Param[] }
export type BatchResult = { rowsAffected: number; lastInsertId: number }

export interface Db {
  select<T>(sql: string, params?: Param[]): Promise<T[]>
  /** The only way to write. All statements are kept, or none. */
  batch(statements: Statement[]): Promise<BatchResult[]>
}
