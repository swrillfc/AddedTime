import {
  type InsightCard,
  type InsightMatch,
  cardTiming,
  compare,
  monthly,
  partOfMatch,
  reasons,
  standOut,
} from './insights'

let id = 0
const match = (over: Partial<InsightMatch> = {}): InsightMatch => ({
  id: ++id,
  date: '2026-04-01',
  home: 'Reds',
  away: 'Blues',
  league: 'Youth',
  ageGroup: 'U15',
  role: 'Centre Referee',
  assigner: null,
  venue: 'Park',
  surface: 'grass',
  hour: 14,
  rainIn: 0,
  temperatureF: 65,
  goals: 3,
  yellows: 2,
  reds: 0,
  payCents: null,
  driveCents: null,
  paidAfter: null,
  ...over,
})
const many = (n: number, over: (i: number) => Partial<InsightMatch>) =>
  Array.from({ length: n }, (_, i) => match(over(i)))
const card = (over: Partial<InsightCard>): InsightCard => ({
  matchId: 1,
  card: 'yellow',
  label: 'Dissent',
  period: '2H',
  minute: 85,
  halfMinutes: 45,
  ...over,
})
const says = (matches: InsightMatch[], cards: InsightCard[] = [], byDate = false) =>
  standOut(matches, cards, { today: '2026-12-27', byDate }).map((s) => s.text)

test('a match is cut into six, whatever its length', () => {
  const at = (minute: number, period: InsightCard['period'], halfMinutes = 45) =>
    partOfMatch(card({ minute, period, halfMinutes }))
  expect([at(1, '1H'), at(15, '1H'), at(16, '1H'), at(45, '1H'), at(46, '2H'), at(90, '2H')]).toEqual([
    0, 0, 1, 2, 3, 5,
  ])
  expect([at(30, '1H', 30), at(31, null, 30), at(60, null, 30)]).toEqual([2, 3, 5])
  expect(at(47, '1H')).toBe(2) // time added on
  expect([at(100, 'ET1'), at(45, 'HT'), partOfMatch(card({ minute: null }))]).toEqual([null, null, null])
})

test('cards by part of the match and by reason', () => {
  const cards = [
    card({}),
    card({ minute: 3, period: '1H' }),
    card({ label: null, minute: null }),
    card({ label: 'Persistent infringement (newer sheets: PO)' }),
  ]
  expect(cardTiming(cards)).toEqual([1, 0, 0, 0, 0, 2])
  expect(reasons(cards)).toEqual([
    { name: 'Dissent', n: 2 },
    { name: 'No reason given', n: 1 },
    { name: 'Persistent infringement', n: 1 },
  ])
})

test('groups are averaged, and money covers only the matches that have it', () => {
  const rows = compare(
    [
      match({ yellows: 4, payCents: 6000, driveCents: 2000, paidAfter: 10 }),
      match({ yellows: 1, goals: null }),
      match({ payCents: 7000 }),
      match({ league: null, reds: 1 }),
    ],
    'league',
  )
  expect(rows).toEqual([
    {
      name: 'Youth',
      matches: 3,
      yellows: 7 / 3,
      reds: 0,
      goals: 3,
      payCents: 6500,
      afterDriveCents: 4000,
      paidAfter: 10,
    },
    { name: null, matches: 1, yellows: 2, reds: 1, goals: 3, payCents: null, afterDriveCents: null, paidAfter: null },
  ])
})

test('conditions and start times come from the weather and the clock', () => {
  const names = (key: 'conditions' | 'start', ...m: Partial<InsightMatch>[]) =>
    compare(m.map(match), key)
      .map((g) => g.name)
      .sort()
  expect(
    names(
      'conditions',
      { rainIn: 0.2, temperatureF: 90 },
      { temperatureF: 85 },
      { temperatureF: 45 },
      {},
      { temperatureF: null, rainIn: null },
    ),
  ).toEqual(['Cold (45°F or below)', 'Hot (85°F or above)', 'Mild', 'Rain', null].sort())
  expect(names('start', { hour: 9 }, { hour: 12 }, { hour: 17 })).toEqual(['Afternoon', 'Evening', 'Morning'])
})

test('a clear difference is said, with the matches behind it', () => {
  const matches = [
    ...many(20, (i) => ({ ageGroup: 'U17', yellows: 3 + (i % 3) })),
    ...many(40, (i) => ({ yellows: i % 3 })),
  ]
  const [first] = standOut(matches, [], { today: '2026-12-27', byDate: false })
  expect(first).toEqual({
    text: 'U17 matches average 4.0 yellow cards, against 1.0 in your others.',
    basis: '20 matches against 40',
  })
})

test('small groups, small gaps and chance say nothing', () => {
  expect(says([...many(9, () => ({ ageGroup: 'U17', yellows: 6 })), ...many(40, () => ({ yellows: 1 }))])).toEqual([])
  expect(
    says([...many(30, (i) => ({ ageGroup: 'U17', yellows: i % 5 })), ...many(30, (i) => ({ yellows: (i + 1) % 4 }))]),
  ).toEqual([])
  expect(says([])).toEqual([])
})

test('the same matches under two names are said once', () => {
  const matches = [
    ...many(20, () => ({ league: 'Cup', assigner: 'Pat', venue: 'Far', yellows: 5 })),
    ...many(40, () => ({ assigner: 'Sam', yellows: 1 })),
  ]
  expect(says(matches)).toHaveLength(1)
})

test('a slow payer stands out', () => {
  const matches = [
    ...many(12, (i) => ({ league: 'Slow', paidAfter: 30 + (i % 4) })),
    ...many(12, (i) => ({ paidAfter: 6 + (i % 4) })),
  ]
  expect(says(matches)).toContain('Matches in Slow are paid 32 days later on average, against 8 for your others.')
})

test('cards bunched in one part of the match are said, against an even spread', () => {
  const late = [...Array(20).fill(card({})), ...Array(20).fill(card({ minute: 20, period: '1H' }))]
  expect(says([], late)).toEqual([
    '50% of your cards come in the first half, middle third. An even spread would be 17%.',
  ])
  expect(
    says(
      [],
      Array.from({ length: 36 }, (_, i) => card({ minute: (i % 6) * 15 + 1, period: null })),
    ),
  ).toEqual([])
})

test('this year is compared with the same days of last year, unless dates are chosen', () => {
  const matches = [
    ...many(12, () => ({ date: '2026-05-01' })),
    ...many(8, () => ({ date: '2025-05-01' })),
    match({ date: '2025-12-30' }),
  ]
  expect(says(matches, [], true)).toEqual(['You have worked 12 matches in 2026, 4 more than by this date in 2025.'])
  expect(says(matches)).toEqual([])
})

test('months without a match are shown too, for the last twelve', () => {
  const months = monthly([
    match({ date: '2024-01-05' }),
    match({ date: '2026-01-05' }),
    match({ date: '2025-11-05' }),
    match({ date: '2025-11-06' }),
  ])
  expect(months).toHaveLength(12)
  expect(months.slice(-3)).toEqual([
    { name: 'November 2025', n: 2 },
    { name: 'December 2025', n: 0 },
    { name: 'January 2026', n: 1 },
  ])
  expect(monthly([match({ date: '2026-01-05' })])).toEqual([{ name: 'January 2026', n: 1 }])
  expect(monthly([])).toEqual([])
})
