import { answer, askFields, readQuery } from './ask'
import type { InsightCard, InsightMatch } from './insights'

const match = (id: number, over: Partial<InsightMatch> = {}): InsightMatch => ({
  id,
  date: '2026-04-01',
  home: 'Lakeside United',
  away: 'Derby',
  league: 'Youth',
  ageGroup: 'U15',
  role: 'Centre Referee',
  assigner: null,
  venue: 'Park',
  surface: 'Grass',
  hour: 14,
  rainIn: 0,
  temperatureF: 65,
  goals: 3,
  yellows: 2,
  reds: 0,
  payCents: 6000,
  driveCents: null,
  paidAfter: 5,
  ...over,
})
const MATCHES = [
  match(1),
  match(2, { ageGroup: 'U17', yellows: 5, payCents: 8000 }),
  match(3, { ageGroup: 'U17', yellows: 2, date: '2025-05-01', payCents: null, home: 'Triad' }),
  match(4, { ageGroup: null, yellows: 0 }),
]
const card = (matchId: number, label: string): InsightCard => ({
  matchId,
  card: 'yellow',
  label,
  period: '2H',
  minute: 80,
  halfMinutes: 45,
})
const CARDS = [
  card(1, 'Dissent'),
  card(1, 'Dissent (older sheets)'),
  card(2, 'Dissent'),
  card(2, 'Delaying the restart'),
]
const fields = askFields(MATCHES, CARDS, [{ name: 'Fall 2026', from: '2026-08-01', to: '2026-11-30' }], '2026-12-27')
const ask = (raw: Record<string, string>) => {
  const query = readQuery(raw, fields)
  return query && answer(query, MATCHES, CARDS)
}

test('the model may only choose from what the matches contain', () => {
  const choices = Object.fromEntries(fields.map((f) => [f.name, f.choices]))
  expect(choices.ageGroup).toEqual(['any', 'U17', 'U15'])
  expect(choices.assigner).toBeUndefined()
  expect(choices.reason).toEqual(['any', 'Dissent', 'Delaying the restart'])
  expect(choices.period).toEqual([
    'all time',
    'this year',
    'last year',
    'this month',
    'last month',
    '2026',
    '2025',
    'Fall 2026',
  ])
  expect(choices.team).toBeNull()
})

test('totals and averages come from the matches, and say what was counted', () => {
  expect(ask({ measure: 'yellow cards', ageGroup: 'U17' })).toEqual({
    headline: '7 yellow cards in 2 matches, 3.5 a match',
    counted: ['U17'],
    rows: null,
  })
  expect(ask({ measure: 'yellow cards', ageGroup: 'U17', period: 'this year' })).toMatchObject({
    headline: '5 yellow cards in 1 match',
    counted: ['U17', 'this year'],
  })
  expect(ask({ measure: 'pay' })).toMatchObject({ headline: '$200.00 from 3 matches, $66.67 a match' })
  expect(ask({ measure: 'days to be paid' })).toMatchObject({
    headline: 'Paid after 5 days on average, over 4 matches',
  })
  expect(ask({ measure: 'matches', team: 'lakeside' })).toMatchObject({
    headline: '3 matches',
    counted: ['teams with "lakeside" in the name'],
  })
  expect(ask({ measure: 'yellow cards', reason: 'Dissent' })).toMatchObject({
    headline: '3 yellow cards in 4 matches, 0.8 a match',
    counted: ['Dissent'],
  })
})

test('a breakdown is sorted, highest first, or by month', () => {
  expect(ask({ measure: 'yellow cards', breakdown: 'Age group' })?.rows).toEqual([
    { name: 'U17', matches: 2, total: '7', average: '3.5' },
    { name: 'U15', matches: 1, total: '2', average: '2.0' },
    { name: 'Not recorded', matches: 1, total: '0', average: '0.0' },
  ])
  expect(ask({ measure: 'matches', breakdown: 'Month' })?.rows?.map((r) => [r.name, r.matches])).toEqual([
    ['May 2025', 1],
    ['April 2026', 3],
  ])
})

test('nothing to count, or nothing it can count', () => {
  expect(ask({ measure: 'yellow cards', period: 'last month' })).toMatchObject({
    headline: 'No matches to count',
    rows: null,
  })
  expect(ask({ measure: 'pay', period: 'last year' })).toMatchObject({ headline: 'No matches to count' })
  expect(ask({ measure: 'something else' })).toBeNull()
  expect(ask({})).toBeNull()
})

test('an answer outside the choices is ignored', () => {
  expect(ask({ measure: 'matches', ageGroup: 'U99', breakdown: 'Shoe size', team: 'none' })).toEqual({
    headline: '4 matches',
    counted: [],
    rows: null,
  })
})
