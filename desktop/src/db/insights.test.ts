import { emptyFee, emptyTrip } from '@/domain/finances'
import { NO_FILTER } from '@/domain/filters'
import { emptyMatch, type MatchDraft } from '@/domain/matches/match'
import { saveFee, saveTrip } from './finances'
import { insightData, teamsAhead } from './insights'
import { saveMatch } from './matches'
import { createTestDb } from './testDb'
import type { Db } from './types'
import { saveVenue } from './venues'

const NOW = Date.UTC(2026, 11, 27)
async function seeded() {
  const db = createTestDb()
  await db.batch([{ sql: "INSERT INTO leagues (name) VALUES ('Youth')", params: [] }])
  await saveVenue(db, {
    name: 'Park',
    address: '',
    location: '',
    roundTripMiles: '',
    notes: '',
    fields: [{ name: '1', surface: 'turf' }],
  })
  return db
}
const add = (db: Db, over: Partial<MatchDraft>) =>
  saveMatch(db, {
    ...emptyMatch('2026-08-01', 'America/New_York'),
    status: 'completed',
    myRoleId: '1',
    home: 'A',
    away: 'B',
    ...over,
  })
const card = (db: Db, match: number, side: string, colour = 'yellow', minute = 50) =>
  db.batch([
    {
      sql: "INSERT INTO match_events (match_id, type, card, side, minute, misconduct_code_id, created_at) VALUES (?, 'card', ?, ?, ?, (SELECT min(id) FROM misconduct_codes WHERE card = ?), 0)",
      params: [match, colour, side, minute, colour],
    },
  ])
const score = (home: string, away: string) => ({ ...emptyMatch('2026-01-01', 'UTC').score, ft: { home, away } })

test('a match brings its cards, goals, clock, pay and share of the drive', async () => {
  const db = await seeded()
  await add(db, { leagueId: '1', fieldId: '1', surface: 'turf', time: '18:30', score: score('2', '1') })
  await add(db, { home: 'C' })
  await add(db, { home: 'Later', status: 'scheduled' })
  await card(db, 1, 'home')
  await card(db, 1, 'away', 'red')
  await saveTrip(db, emptyTrip('2026-08-01', { destination: 'Park', purpose: 'x', miles: '100', matchIds: [1, 2] }))
  await saveFee(db, emptyFee({ matchId: 1, amount: '60', status: 'paid', paidOn: '2026-08-11' }))
  await saveFee(db, emptyFee({ matchId: 1, kind: 'travel', amount: '10', status: 'paid', paidOn: '2026-08-21' }))
  await saveFee(db, emptyFee({ matchId: 1, amount: '99', status: 'written_off' }))
  await saveFee(db, emptyFee({ matchId: 2, amount: '50' }))
  const { matches, cards } = await insightData(db, NO_FILTER)
  expect(matches).toEqual([
    {
      id: 1,
      date: '2026-08-01',
      home: 'A',
      away: 'B',
      league: 'Youth',
      ageGroup: null,
      role: 'Centre Referee',
      assigner: null,
      venue: 'Park',
      surface: 'Turf',
      hour: 18,
      rainIn: null,
      temperatureF: null,
      goals: 3,
      yellows: 1,
      reds: 1,
      payCents: 7000,
      driveCents: 3800,
      paidAfter: 20,
    },
    expect.objectContaining({
      id: 2,
      league: null,
      goals: null,
      hour: null,
      payCents: 5000,
      driveCents: 3800,
      paidAfter: null,
    }),
  ])
  expect(cards).toEqual([
    { matchId: 1, card: 'yellow', label: 'Unsporting behaviour', period: null, minute: 50, halfMinutes: 45 },
    { matchId: 1, card: 'red', label: 'Serious foul play', period: null, minute: 50, halfMinutes: 45 },
  ])
  const filtered = await insightData(db, { ...NO_FILTER, search: 'C' })
  expect([filtered.matches.length, filtered.cards.length]).toEqual([1, 0])
})

test('teams in your next matches come with what you have seen of them', async () => {
  const db = await seeded()
  await add(db, { home: 'Reds', away: 'Blues', date: '2026-03-01' })
  await add(db, { home: 'Greens', away: 'reds ', date: '2026-05-01' })
  await card(db, 1, 'home')
  await card(db, 1, 'away')
  await card(db, 2, 'away', 'red')
  await add(db, { home: 'REDS', away: 'New', date: '2027-01-09', status: 'scheduled' })
  await add(db, { home: 'New', away: 'Newer', date: '2027-01-08', status: 'scheduled' })
  await add(db, { home: 'Reds', away: 'Missed', date: '2026-01-08', status: 'scheduled' })
  expect(await teamsAhead(db, NOW, '2026-12-27')).toEqual([
    {
      matchId: 3,
      date: '2027-01-09',
      home: 'REDS',
      away: 'New',
      team: 'REDS',
      seen: 2,
      last: '2026-05-01',
      yellows: 1,
      reds: 1,
    },
  ])
})
