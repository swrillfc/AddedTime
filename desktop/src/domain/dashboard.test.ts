import type { MatchListItem } from '@/db/matches'
import { summarise } from './dashboard'

const NOW = Date.parse('2026-04-10T16:00:00Z')
let id = 0
const match = (over: Partial<MatchListItem>): MatchListItem => ({
  id: ++id, date: '2026-04-01', kickoffAt: Date.parse('2026-04-01T14:00:00Z'), timeZone: 'America/New_York', home: 'A', away: 'B',
  league: 'One', ageGroup: null, role: 'CR', roleName: 'Centre Referee', venue: null, field: null, status: 'completed',
  ftHome: null, ftAway: null, yellows: 0, reds: 0, reportStatus: null, ...over,
})

test('worked matches, by role and by league, most first', () => {
  const s = summarise(
    [
      match({ yellows: 3 }),
      match({ yellows: 2, reds: 1, league: null }),
      match({ roleName: '4th Official', status: 'abandoned' }),
      match({ status: 'cancelled' }),
      match({ status: 'scheduled' }),
    ],
    NOW,
  )
  expect(s.total).toBe(5)
  expect(s.worked).toBe(3)
  expect(s.byRole).toEqual([{ name: 'Centre Referee', n: 2 }, { name: '4th Official', n: 1 }])
  expect(s.byLeague).toEqual([{ name: 'One', n: 2 }, { name: 'No league', n: 1 }])
  expect([s.yellows, s.reds]).toEqual([5, 1])
})

test('the next five, soonest first, today still counting when there is no time', () => {
  const at = (date: string, time?: string) =>
    match({ status: 'scheduled', date, kickoffAt: time ? Date.parse(`${date}T${time}:00-04:00`) : null })
  const later = ['2026-05-05', '2026-05-04', '2026-05-03', '2026-05-02', '2026-05-01'].map((d) => at(d, '10:00'))
  const today = at('2026-04-10')
  const missed = at('2026-04-10', '09:00')
  const { upcoming } = summarise([...later, missed, today], NOW)
  expect(upcoming.map((m) => m.date)).toEqual(['2026-04-10', '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04'])
  expect(upcoming).not.toContain(missed)
})

test('reports to finish: worked, without a final, oldest first', () => {
  const old = match({ date: '2026-01-01', kickoffAt: null })
  const draft = match({ reportStatus: 'draft' })
  const { toReport } = summarise([draft, match({ reportStatus: 'final' }), match({ reportStatus: 'submitted' }), old, match({ status: 'scheduled' })], NOW)
  expect(toReport).toEqual([old, draft])
})
