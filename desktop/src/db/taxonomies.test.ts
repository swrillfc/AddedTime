import { TAXONOMIES, type TaxonomyKey } from '@/domain/taxonomies/definitions'
import { deleteRow, listRows, saveRow, setArchived } from './taxonomies'
import { createTestDb } from './testDb'

const keys = Object.keys(TAXONOMIES) as TaxonomyKey[]

test('usedBy covers every foreign key in the schema', async () => {
  const db = createTestDb()
  const fks = await db.select<{ t: string; c: string; p: string }>(
    `SELECT DISTINCT m.name t, f."from" c, f."table" p
     FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table'`,
  )
  for (const def of Object.values(TAXONOMIES))
    expect(def.usedBy.map((u) => `${u.table}.${u.column}`).sort()).toEqual(
      fks
        .filter((f) => f.p === def.key && !(def.key === 'misconduct_codes' && f.c === 'card'))
        .map((f) => `${f.t}.${f.c}`)
        .sort(),
    )
})

test('every column can be edited', async () => {
  const db = createTestDb()
  for (const key of keys) {
    const columns = await db.select<{ name: string }>(`SELECT name FROM pragma_table_info('${key}')`)
    expect(TAXONOMIES[key].fields.map((f) => f.name).sort()).toEqual(
      columns.map((c) => c.name).filter((n) => !['id', 'archived'].includes(n)).sort(),
    )
  }
})

test('every list can be read', async () => {
  const db = createTestDb()
  for (const key of keys) await expect(listRows(db, key)).resolves.toBeInstanceOf(Array)
  expect((await listRows(db, 'age_groups')).map((r) => r.name).slice(0, 2)).toEqual(['U12', 'U13'])
})

test('a new age group goes to the end, and editing keeps its place', async () => {
  const db = createTestDb()
  await saveRow(db, 'age_groups', { name: 'Veterans', half_minutes: '35' })
  expect((await listRows(db, 'age_groups')).at(-1)).toMatchObject({ name: 'Veterans', half_minutes: 35 })
  const [first] = await listRows(db, 'age_groups')
  await saveRow(db, 'age_groups', { ...first, name: 'U12 Girls' }, first.id)
  expect((await listRows(db, 'age_groups'))[0]).toMatchObject({ id: first.id, name: 'U12 Girls' })
})

test('an age group can be put anywhere in the list', async () => {
  const db = createTestDb()
  await saveRow(db, 'age_groups', { name: 'U10', half_minutes: '25', sort_order: '10' })
  expect((await listRows(db, 'age_groups'))[0]).toMatchObject({ name: 'U10' })
})

test('a league with a fee schedule is not deleted', async () => {
  const db = createTestDb()
  await saveRow(db, 'leagues', { name: 'NCYSA', kind: 'league' })
  const [{ id }] = await listRows(db, 'leagues')
  await db.batch([{ sql: 'INSERT INTO fee_schedules (league_id, amount_cents) VALUES (?, 5000)', params: [id] }])
  expect(await deleteRow(db, 'leagues', id)).toEqual({ deleted: false, usedBy: 1 })
  expect(await listRows(db, 'leagues')).toHaveLength(1)
})

test('an unused row is deleted; an archived one is hidden and still blocks its name', async () => {
  const db = createTestDb()
  await saveRow(db, 'tags', { name: 'Derby' })
  const id = (await listRows(db, 'tags')).find((r) => r.name === 'Derby')!.id
  await setArchived(db, 'tags', id, true)
  expect((await listRows(db, 'tags')).some((r) => r.id === id)).toBe(false)
  expect(await saveRow(db, 'tags', { name: 'derby' })).toEqual({
    ok: false,
    errors: { name: 'Already in this list (archived)' },
  })
  expect(await deleteRow(db, 'tags', id)).toEqual({ deleted: true, usedBy: 0 })
})

test('a code already on a card keeps its colour', async () => {
  const db = createTestDb()
  const ub = (await listRows(db, 'misconduct_codes')).find((r) => r.code === 'UB')!
  await db.batch([
    {
      sql: `INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, created_at, updated_at)
            VALUES ('2026-09-12', 'America/New_York', 1, 'A', 'B', 0, 0)`,
      params: [],
    },
    {
      sql: `INSERT INTO match_events (match_id, type, card, misconduct_code_id, created_at) VALUES (?, 'card', 'yellow', ?, 0)`,
      params: [{ $ref: 0 }, ub.id],
    },
  ])
  expect(await saveRow(db, 'misconduct_codes', { ...ub, card: 'red' }, ub.id)).toEqual({
    ok: false,
    errors: { card: 'Used by 1 card, so its colour cannot change' },
  })
  expect(await saveRow(db, 'misconduct_codes', { ...ub, label: 'Unsporting' }, ub.id)).toMatchObject({ ok: true })
})
