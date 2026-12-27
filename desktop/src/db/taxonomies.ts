import { TAXONOMIES, type TaxonomyKey } from '@/domain/taxonomies/definitions'
import { type Row, type Validation, validate } from '@/domain/taxonomies/validate'
import type { Db } from './types'

// Table and column names in this file come only from TAXONOMIES, never from input.

export function listRows(db: Db, key: TaxonomyKey, { includeArchived = false } = {}): Promise<Row[]> {
  const { orderBy, canArchive } = TAXONOMIES[key]
  const where = canArchive && !includeArchived ? 'WHERE archived = 0' : ''
  return db.select<Row>(`SELECT * FROM ${key} ${where} ORDER BY ${orderBy}`)
}

export async function saveRow(
  db: Db,
  key: TaxonomyKey,
  raw: Record<string, unknown>,
  id?: number,
): Promise<Validation> {
  const def = TAXONOMIES[key]
  const existing = await listRows(db, key, { includeArchived: true })
  const result = validate(def, raw, existing, id)
  if (!result.ok) return result

  const columns = def.fields.map((f) => f.name)
  const params = columns.map((c) => result.values[c])
  // A blank list position means the end.
  const marks = columns.map((c) =>
    c === 'sort_order' ? `coalesce(?, (SELECT coalesce(max(sort_order), 0) + 1 FROM ${key}))` : '?',
  )

  if (id !== undefined) {
    if (key === 'misconduct_codes' && existing.find((r) => r.id === id)?.card !== result.values.card) {
      const used = await usageCount(db, key, id)
      if (used)
        return {
          ok: false,
          errors: { card: `Used by ${used} ${used === 1 ? 'card' : 'cards'}, so its colour cannot change` },
        }
    }
    const set = columns.map((c, i) => `${c} = ${marks[i]}`).join(', ')
    await db.batch([{ sql: `UPDATE ${key} SET ${set} WHERE id = ?`, params: [...params, id] }])
    return result
  }

  await db.batch([{ sql: `INSERT INTO ${key} (${columns.join(', ')}) VALUES (${marks.join(', ')})`, params }])
  return result
}

export async function setArchived(db: Db, key: TaxonomyKey, id: number, archived: boolean): Promise<void> {
  await db.batch([{ sql: `UPDATE ${key} SET archived = ? WHERE id = ?`, params: [archived, id] }])
}

export async function usageCount(db: Db, key: TaxonomyKey, id: number): Promise<number> {
  const { usedBy } = TAXONOMIES[key]
  if (!usedBy.length) return 0
  const counts = usedBy.map(({ table, column }) => `(SELECT count(*) FROM ${table} WHERE ${column} = ?)`)
  const [{ n }] = await db.select<{ n: number }>(
    `SELECT ${counts.join(' + ')} AS n`,
    usedBy.map(() => id),
  )
  return n
}

/** Deletes only what nothing refers to; otherwise says how many records do. */
export async function deleteRow(
  db: Db,
  key: TaxonomyKey,
  id: number,
): Promise<{ deleted: boolean; usedBy: number }> {
  const usedBy = await usageCount(db, key, id)
  if (usedBy) return { deleted: false, usedBy }
  await db.batch([{ sql: `DELETE FROM ${key} WHERE id = ?`, params: [id] }])
  return { deleted: true, usedBy: 0 }
}
