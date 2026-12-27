import type { VenueDraft } from '@/domain/venues'
import { createTestDb } from './testDb'
import type { Db } from './types'
import { deleteVenue, listVenues, saveVenue } from './venues'

const draft = (over: Partial<VenueDraft> = {}): VenueDraft => ({
  name: 'Example Park',
  address: '',
  location: '',
  roundTripMiles: '42.5',
  notes: '',
  fields: [
    { name: 'Field 1', surface: 'grass' },
    { name: 'Field 2', surface: 'turf' },
  ],
  ...over,
})

const matchOn = (db: Db, fieldId: number) =>
  db.batch([
    {
      sql: `INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, field_id, created_at, updated_at)
            VALUES ('2026-09-12', 'America/New_York', 1, 'A', 'B', ?, 0, 0)`,
      params: [fieldId],
    },
  ])

test('a venue is saved with its fields in one batch', async () => {
  const real = createTestDb()
  const batch = vi.fn(real.batch)
  const db = { ...real, batch }
  expect((await saveVenue(db, draft())).ok).toBe(true)
  expect(batch).toHaveBeenCalledTimes(1)
  const [venue] = await listVenues(db)
  expect(venue).toMatchObject({ name: 'Example Park', address: null, round_trip_miles: 42.5, archived: 0 })
  expect(venue.fields.map((f) => [f.name, f.surface])).toEqual([
    ['Field 1', 'grass'],
    ['Field 2', 'turf'],
  ])
})

test('names are unique, ignoring case', async () => {
  const db = createTestDb()
  await saveVenue(db, draft())
  expect(await saveVenue(db, draft({ name: 'example park ' }))).toEqual({
    ok: false,
    errors: { name: 'Already in this list' },
  })
  const twice = draft({ name: 'B', fields: [{ name: 'A', surface: 'grass' }, { name: ' a', surface: 'turf' }] })
  expect(await saveVenue(db, twice)).toEqual({ ok: false, errors: { 'fields.1': 'Already in this list' } })
  // The same field name at another venue is fine.
  expect((await saveVenue(db, draft({ name: 'B' }))).ok).toBe(true)
})

test.each([
  ['42.5', null],
  ['', null],
  ['0', null],
  ['abc', 'Enter miles, such as 42.5'],
  ['-1', 'Enter miles, such as 42.5'],
])('miles %s', async (roundTripMiles, error) => {
  const result = await saveVenue(createTestDb(), draft({ roundTripMiles }))
  expect(result.ok ? null : result.errors.roundTripMiles).toBe(error)
})

test('a venue needs a name and at least one named field', async () => {
  expect(await saveVenue(createTestDb(), draft({ name: ' ', fields: [{ name: '', surface: 'grass' }] }))).toEqual({
    ok: false,
    errors: { name: 'Required', 'fields.0': 'Required' },
  })
  expect(await saveVenue(createTestDb(), draft({ fields: [] }))).toEqual({
    ok: false,
    errors: { fields: 'Add at least one field' },
  })
})

test('editing keeps field ids, even when names are swapped', async () => {
  const db = createTestDb()
  await saveVenue(db, draft())
  const [venue] = await listVenues(db)
  const [one, two] = venue.fields
  const swapped = [
    { ...one, name: 'Field 2' },
    { ...two, name: 'Field 1' },
    { name: 'Field 3', surface: 'indoor' as const },
  ]
  expect((await saveVenue(db, draft({ fields: swapped }), venue.id)).ok).toBe(true)
  const after = (await listVenues(db))[0].fields
  expect(after.find((f) => f.id === one.id)?.name).toBe('Field 2')
  expect(after.find((f) => f.id === two.id)?.name).toBe('Field 1')
  expect(after).toHaveLength(3)
})

test('a field with matches cannot be removed, and one without can', async () => {
  const db = createTestDb()
  await saveVenue(db, draft())
  const [venue] = await listVenues(db)
  const [one, two] = venue.fields
  await matchOn(db, one.id)
  const result = await saveVenue(db, draft({ fields: [two] }), venue.id)
  expect(result).toEqual({ ok: false, errors: { fields: 'Field 1 cannot be removed. Used by 1 match.' } })
  expect((await saveVenue(db, draft({ fields: [one] }), venue.id)).ok).toBe(true)
  expect((await listVenues(db))[0].fields).toHaveLength(1)
})

test('only an unused venue is deleted', async () => {
  const db = createTestDb()
  await saveVenue(db, draft())
  await saveVenue(db, draft({ name: 'Other' }))
  const [park, other] = await listVenues(db)
  await matchOn(db, park.fields[0].id)
  expect(await deleteVenue(db, park.id)).toEqual({ deleted: false, usedBy: 1 })
  expect(await deleteVenue(db, other.id)).toEqual({ deleted: true, usedBy: 0 })
  expect((await listVenues(db)).map((v) => v.name)).toEqual(['Example Park'])
})
