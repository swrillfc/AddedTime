import type { Db } from './types'

/** You, as reports name you. */
export type Referee = { name: string; email: string }

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db.select<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
  return row ? (JSON.parse(row.value) as T) : null
}

export async function saveSetting(db: Db, key: string, value: unknown): Promise<void> {
  await db.batch([
    {
      sql: 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      params: [key, JSON.stringify(value)],
    },
  ])
}

export const getReferee = async (db: Db): Promise<Referee> =>
  (await getSetting<Referee>(db, 'referee')) ?? { name: '', email: '' }

export const saveReferee = (db: Db, { name, email }: Referee) =>
  saveSetting(db, 'referee', { name: name.trim(), email: email.trim() })
