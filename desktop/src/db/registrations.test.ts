import { emptyMatch } from '@/domain/matches/match'
import { emptyRegistration, emptyRequirement, toDraft } from '@/domain/registrations'
import { matchContext, saveMatch } from './matches'
import {
  deleteRegistration,
  listRegistrations,
  listRequirements,
  removeTerm,
  renewRegistration,
  saveRegistration,
  saveRequirement,
} from './registrations'
import { createTestDb } from './testDb'
import type { Db } from './types'

async function seeded(): Promise<Db> {
  const db = createTestDb()
  await db.batch([{ sql: "INSERT INTO leagues (name) VALUES ('College'), ('Youth')", params: [] }])
  await saveRegistration(db, { ...emptyRegistration(), name: 'NISOA', startsOn: '2026-01-01', expiresOn: '2026-12-31', member_no: 'A1', fee: '95', leagueIds: [1] })
  await saveRegistration(db, { ...emptyRegistration(), name: 'CRO', expiresOn: '2027-06-30', leagueIds: [1, 2] })
  await saveRequirement(db, { ...emptyRequirement(), name: 'Background check', expiresOn: '2027-03-01', registrationIds: [1, 2] })
  return db
}
const match = (db: Db, date: string, leagueId: string, status = 'scheduled') =>
  saveMatch(db, { ...emptyMatch(date, 'America/New_York'), status: status as 'scheduled', leagueId, myRoleId: '1', home: 'A', away: 'B' })
const lapsed = async (db: Db, id: number) => (await matchContext(db, id)).lapsed

test('a saved registration reads back the same, with its leagues and requirements', async () => {
  const db = await seeded()
  const [cro, nisoa] = await listRegistrations(db)
  expect([cro.name, cro.leagueIds]).toEqual(['CRO', [1, 2]])
  expect(nisoa).toMatchObject({ member_no: 'A1', fee_cents: 9500, leagueIds: [1], terms: [] })
  expect((await listRequirements(db))[0].registrationIds).toEqual([1, 2])
  await saveRegistration(db, { ...toDraft(cro), leagueIds: [2] }, cro.id)
  expect((await listRegistrations(db))[0].leagueIds).toEqual([2])
})

test('renewing moves the dates on and keeps the old period', async () => {
  const db = await seeded()
  const nisoa = (await listRegistrations(db))[1]
  const result = await renewRegistration(db, { ...toDraft(nisoa), startsOn: '2027-01-01', expiresOn: '2027-12-31', fee: '99.00' }, nisoa.id)
  expect(result.ok).toBe(true)
  const after = (await listRegistrations(db))[1]
  expect(after).toMatchObject({ starts_on: '2027-01-01', expires_on: '2027-12-31', fee_cents: 9900, leagueIds: [1] })
  expect(after.terms).toMatchObject([{ starts_on: '2026-01-01', expires_on: '2026-12-31', fee_cents: 9500, member_no: 'A1' }])
  await removeTerm(db, after.terms[0].id)
  expect((await listRegistrations(db))[1].terms).toEqual([])
})

test('renewing has to move the expiry later', async () => {
  const db = await seeded()
  const nisoa = (await listRegistrations(db))[1]
  const result = await renewRegistration(db, toDraft(nisoa), nisoa.id)
  expect(!result.ok && result.errors).toEqual({ expiresOn: 'Has to be after December 31, 2026' })
  const blank = await renewRegistration(db, { ...toDraft(nisoa), expiresOn: '' }, nisoa.id)
  expect(!blank.ok && blank.errors).toEqual({ expiresOn: 'Required' })
  expect((await listRegistrations(db))[1].terms).toEqual([])
})

test('a match still to come says what will have expired by then', async () => {
  const db = await seeded()
  const before = await match(db, '2026-12-31', '1')
  const after = await match(db, '2027-01-02', '1')
  const later = await match(db, '2027-04-01', '1')
  const youth = await match(db, '2027-01-02', '2')
  const played = await match(db, '2027-01-02', '1', 'cancelled')
  const id = (r: typeof before) => (r.ok ? r.id! : 0)
  expect(await lapsed(db, id(before))).toEqual([])
  expect(await lapsed(db, id(after))).toEqual([{ name: 'NISOA', expiresOn: '2026-12-31', neededBy: null }])
  // The check counts towards both, but is said once.
  expect(await lapsed(db, id(later))).toEqual([
    { name: 'NISOA', expiresOn: '2026-12-31', neededBy: null },
    { name: 'Background check', expiresOn: '2027-03-01', neededBy: 'CRO, NISOA' },
  ])
  expect(await lapsed(db, id(youth))).toEqual([])
  expect(await lapsed(db, id(played))).toEqual([])
  const rows = await listRegistrations(db)
  expect(rows.map((r) => r.matchesAfter)).toEqual([0, 2])
  expect((await listRequirements(db))[0].matchesAfter).toBe(1)
})

test('deleting a registration leaves its requirements and leagues', async () => {
  const db = await seeded()
  await deleteRegistration(db, 1)
  expect((await listRegistrations(db)).map((r) => r.name)).toEqual(['CRO'])
  expect((await listRequirements(db))[0].registrationIds).toEqual([2])
  expect(await db.select('SELECT id FROM leagues')).toHaveLength(2)
})
