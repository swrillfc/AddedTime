import { emptyMatch, type MatchDraft } from '@/domain/matches/match'
import { deleteMatch, getMatch, listMatches, matchContents, matchContext, saveMatch } from './matches'
import { listOfficials } from './officials'
import { setArchived } from './taxonomies'
import { createTestDb } from './testDb'
import type { Db } from './types'

const draft = (over: Partial<MatchDraft> = {}): MatchDraft => ({
  ...emptyMatch('2026-09-12', 'America/New_York'),
  time: '14:30',
  myRoleId: '1',
  home: 'Lakeside United',
  away: 'Ridgeview FC',
  ...over,
})
const person = (name: string, roleId: string, email = '') => ({ name, roleId, email })
const save = async (db: Db, over: Partial<MatchDraft> = {}, id?: number) => {
  const result = await saveMatch(db, draft(over), id)
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.id!
}
const run = (db: Db, sql: string) => db.batch([{ sql, params: [] }])

test('a match with new officials is saved in one batch and reads back the same', async () => {
  const real = createTestDb()
  const batch = vi.fn(real.batch)
  const db = { ...real, batch }
  const typed = draft({
    crew: [person('Jordan Example', '2', 'j@example.com'), person('Casey Placeholder', '3')],
    tagIds: [1, 2],
    score: { ...draft().score, ft: { home: '2', away: '1' } },
    status: 'completed',
    weather: 'Clear',
  })
  const result = await saveMatch(db, typed)
  expect(batch).toHaveBeenCalledTimes(1)
  const back = await getMatch(db, result.id!)
  expect(back).toEqual({
    ...typed,
    crew: [
      { officialId: 1, ...typed.crew[0], knownEmail: 'j@example.com' },
      { officialId: 2, ...typed.crew[1], knownEmail: '' },
    ],
  })
  expect(await getMatch(db, 99)).toBeNull()
})

test('a failure on the last statement leaves nothing behind', async () => {
  const db = createTestDb()
  await expect(saveMatch(db, draft({ crew: [person('New Person', '2')], tagIds: [999] }))).rejects.toThrow(/FOREIGN KEY/)
  expect(await listMatches(db)).toEqual([])
  expect(await listOfficials(db)).toEqual([])
})

test('a known official is reused, and a typed email updates theirs', async () => {
  const db = createTestDb()
  await save(db, { crew: [person('Jordan Example', '2', 'old@example.com')] })
  await save(db, { crew: [person('jordan example', '3', '')] })
  expect(await listOfficials(db)).toMatchObject([{ name: 'Jordan Example', email: 'old@example.com' }])
  await save(db, { crew: [person('Jordan Example', '3', 'new@example.com')] })
  expect(await listOfficials(db)).toMatchObject([{ name: 'Jordan Example', email: 'new@example.com' }])
})

test('editing replaces crew and tags, and keeps events and the report', async () => {
  const db = createTestDb()
  const id = await save(db, { crew: [person('A', '2'), person('B', '3')], tagIds: [1] })
  await run(db, `INSERT INTO match_events (match_id, type, created_at) VALUES (${id}, 'injury', 0)`)
  await run(db, `INSERT INTO match_reports (match_id, definition_snapshot, updated_at) VALUES (${id}, '{}', 0)`)
  await run(db, 'UPDATE matches SET updated_at = 0')
  await save(db, { home: 'New Name', crew: [person('B', '2')], tagIds: [3] }, id)
  expect(await getMatch(db, id)).toMatchObject({ home: 'New Name', tagIds: [3], crew: [{ name: 'B', roleId: '2' }] })
  expect(await matchContents(db, id)).toMatchObject({ events: 1, reports: 1 })
  const [{ updated_at }] = await db.select<{ updated_at: number }>('SELECT updated_at FROM matches')
  expect(updated_at).toBeGreaterThan(0)
})

test('the list is newest first, with unknown times last in the day', async () => {
  const db = createTestDb()
  await save(db, { home: 'Early', time: '09:00' })
  await save(db, { home: 'No time', time: '' })
  await save(db, { home: 'Late', time: '18:00' })
  await save(db, { home: 'Next day', date: '2026-09-13' })
  expect((await listMatches(db)).map((m) => m.home)).toEqual(['Next day', 'Late', 'Early', 'No time'])
})

test('the list shows looked-up names, archived ones too, and cards', async () => {
  const db = createTestDb()
  await run(db, "INSERT INTO leagues (name) VALUES ('Piedmont')")
  await run(db, "INSERT INTO venues (name) VALUES ('Example Park')")
  await run(db, "INSERT INTO fields (venue_id, name) VALUES (1, 'Field 3')")
  const id = await save(db, { leagueId: '1', fieldId: '1', ageGroupId: '5' })
  await setArchived(db, 'leagues', 1, true)
  await run(db, `INSERT INTO match_events (match_id, type, card, created_at) VALUES (${id}, 'card', 'yellow', 0), (${id}, 'card', 'yellow', 0), (${id}, 'card', 'red', 0)`)
  expect((await listMatches(db))[0]).toMatchObject({
    league: 'Piedmont',
    venue: 'Example Park',
    field: 'Field 3',
    ageGroup: 'U16',
    role: 'CR',
    yellows: 2,
    reds: 1,
    reportStatus: null,
  })
})

test('the same slot and the goal tally feed the warnings', async () => {
  const db = createTestDb()
  await run(db, "INSERT INTO venues (name) VALUES ('Example Park')")
  await run(db, "INSERT INTO fields (venue_id, name) VALUES (1, 'Field 3')")
  const id = await save(db, { fieldId: '1' })
  expect(await matchContext(db, id)).toEqual({ sameSlot: 0, homeGoals: 0, awayGoals: 0, lapsed: [] })
  await save(db, { fieldId: '1' })
  await run(db, `INSERT INTO match_events (match_id, type, side, goal_kind, period, created_at) VALUES
    (${id}, 'goal', 'home', 'open_play', '1H', 0), (${id}, 'goal', 'home', 'own_goal', '2H', 0), (${id}, 'goal', 'home', 'penalty', 'PK', 0)`)
  expect(await matchContext(db, id)).toEqual({ sameSlot: 1, homeGoals: 1, awayGoals: 1, lapsed: [] })
})

test('a match with fees is kept; otherwise everything goes with it', async () => {
  const db = createTestDb()
  const id = await save(db)
  await run(db, `INSERT INTO fees (match_id, amount_cents) VALUES (${id}, 6000)`)
  expect(await deleteMatch(db, id)).toEqual({ deleted: false, fees: 1 })
  await run(db, 'DELETE FROM fees')
  expect(await deleteMatch(db, id)).toEqual({ deleted: true, fees: 0 })
  expect(await listMatches(db)).toEqual([])
})
