import type { Db } from './types'

export type Official = { id: number; name: string; email: string | null }

export const listOfficials = (db: Db): Promise<Official[]> =>
  db.select<Official>('SELECT id, name, email FROM officials ORDER BY name COLLATE NOCASE, id')
