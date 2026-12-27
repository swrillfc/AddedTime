import { emptyMatch } from '@/domain/matches/match'
import { saveMatch } from './matches'
import { recipientsFor } from './reports'
import { createTestDb } from './testDb'

test('reports go to the league, else the assigner, else nobody yet', async () => {
  const db = createTestDb()
  const run = (sql: string) => db.batch([{ sql, params: [] }])
  await run("INSERT INTO assigners (name, email) VALUES ('Pat', 'pat@example.com')")
  await run("INSERT INTO leagues (name, report_email) VALUES ('L', 'a@example.com, b@example.com')")
  const save = (leagueId: string, assignerId: string) =>
    saveMatch(db, { ...emptyMatch('2026-09-12', 'UTC'), myRoleId: '1', home: 'A', away: 'B', leagueId, assignerId })
  await save('1', '1')
  await save('', '1')
  await save('', '')
  expect(await recipientsFor(db, 1)).toBe('a@example.com, b@example.com')
  expect(await recipientsFor(db, 2)).toBe('pat@example.com')
  expect(await recipientsFor(db, 3)).toBe('')
})
