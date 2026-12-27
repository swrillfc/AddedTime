import { emptyEvent } from '@/domain/matches/events'
import { emptyMatch, type MatchDraft } from '@/domain/matches/match'
import { type MatchFilter, matchWhere, NO_FILTER } from '@/domain/filters'
import { saveEvent } from './events'
import { listMatches, saveMatch } from './matches'
import { createTestDb } from './testDb'
import type { Db } from './types'

const score = emptyMatch('', '').score
const pair = (home: string, away: string) => ({ home, away })
// Ids follow the order here, from 1.
const MATCHES: Partial<MatchDraft>[] = [
  { date: '2025-09-06', leagueId: '1', ageGroupId: '3', myRoleId: '1', fieldId: '1', surface: 'grass', tagIds: [1, 2] },
  { date: '2025-10-04', leagueId: '1', ageGroupId: '3', myRoleId: '2', fieldId: '2', surface: 'turf', assignerId: '1' },
  { date: '2025-12-31', leagueId: '2', ageGroupId: '5', myRoleId: '1', fieldId: '3', surface: 'turf', tagIds: [2] },
  { date: '2026-01-01', leagueId: '2', ageGroupId: '5', myRoleId: '3', notes: '100% rain_out risk' },
  { date: '2026-03-07', ageGroupId: '9', home: 'Percent 50% FC' },
  { date: '2026-03-08', externalRef: 'G_77' },
  { date: '2026-03-09', externalRef: 'GX77' },
  { date: '2026-04-01', score: { ...score, ft: pair('1', '1'), et: pair('2', '1') } },
  { date: '2026-04-02', score: { ...score, ft: pair('1', '1'), pk: pair('4', '3') } },
  { date: '2026-04-03', status: 'abandoned', stoppageReason: 'Lightning' },
  { date: '2026-04-04' },
  { date: '2026-04-05', leagueId: '1', ageGroupId: '5', surface: 'turf' },
]

async function setup(): Promise<Db> {
  const db = createTestDb()
  for (const sql of [
    "INSERT INTO leagues (name) VALUES ('One'), ('Two')",
    "INSERT INTO assigners (name) VALUES ('Pat')",
    "INSERT INTO venues (name) VALUES ('Park'), ('Arena')",
    "INSERT INTO fields (venue_id, name) VALUES (1, 'A'), (1, 'B'), (2, 'A')",
  ])
    await db.batch([{ sql, params: [] }])
  for (const m of MATCHES)
    await saveMatch(db, { ...emptyMatch('', 'UTC'), myRoleId: '4', home: 'Home', away: 'Away', ...m })
  const card = { ...emptyEvent('card'), period: '1H', side: 'home' as const, card: 'yellow' as const, codeId: '1' }
  for (const personNumber of ['1', '2', '3']) await saveEvent(db, 1, { ...card, personNumber })
  await saveEvent(db, 11, { ...card, personNumber: '4', card: 'red', codeId: '6' })
  return db
}
const only = (over: Partial<MatchFilter>): MatchFilter => ({ ...NO_FILTER, ...over })

test.each<[string, Partial<MatchFilter>, number[]]>([
  ['nothing', {}, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]],
  ['dates, both ends included', { from: '2025-10-04', to: '2025-12-31' }, [2, 3]],
  ['an open end', { to: '2025-12-31' }, [1, 2, 3]],
  ['one age group', { ageGroupIds: [3] }, [1, 2]],
  ['either age group', { ageGroupIds: [3, 9] }, [1, 2, 5]],
  ['league', { leagueIds: [2] }, [3, 4]],
  ['assigner', { assignerIds: [1] }, [2]],
  ['role', { roleIds: [1] }, [1, 3]],
  ['venue, whichever field', { venueIds: [1] }, [1, 2]],
  ['surface', { surfaces: ['turf'] }, [2, 3, 12]],
  ['tags: a match with both appears once', { tagIds: [1, 2] }, [1, 3]],
  ['red card', { flags: ['red_card'] }, [11]],
  ['any card: three cards, one match', { flags: ['any_card'] }, [1, 11]],
  ['extra time or penalties', { flags: ['overtime_or_pks'] }, [8, 9]],
  ['stopped early', { flags: ['abandoned'] }, [10]],
  ['two kinds together narrow it down', { ageGroupIds: [5], surfaces: ['turf'] }, [3, 12]],
  ['search in teams, ignoring case', { search: ' percent ' }, [5]],
  ['% is an ordinary character', { search: '%' }, [4, 5]],
  ['_ is an ordinary character', { search: 'g_77' }, [6]],
  ['search in notes', { search: 'rain_out' }, [4]],
])('filter by %s', async (_, filter, ids) => {
  const found = await listMatches(await setup(), only(filter))
  expect(found.map((m) => m.id).sort((a, b) => a - b)).toEqual(ids)
})

test('what was typed never becomes part of the SQL', () => {
  const evil = "x' OR 1=1 --"
  const { sql, params } = matchWhere({
    ...NO_FILTER,
    from: evil,
    to: evil,
    search: evil,
    surfaces: [evil],
    leagueIds: [12345],
    tagIds: [12345],
    venueIds: [12345],
  })
  expect(sql).not.toMatch(/OR 1=1|12345/)
  expect(sql.split('?')).toHaveLength(params.length + 1)
})
