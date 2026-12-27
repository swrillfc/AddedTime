import { emptyMatch, type MatchDraft, matchWarnings, validateMatch } from './match'

const draft = (over: Partial<MatchDraft> = {}): MatchDraft => ({
  ...emptyMatch('2026-09-12', 'America/New_York'),
  time: '14:30',
  myRoleId: '1',
  home: 'Lakeside United',
  away: 'Ridgeview FC',
  ...over,
})
type Scores = Partial<Record<'ht' | 'ft' | 'et' | 'pk', [string, string]>>
const score = (scores: Scores) =>
  draft({
    score: {
      ...draft().score,
      ...Object.fromEntries(Object.entries(scores).map(([k, [home, away]]) => [k, { home, away }])),
    },
  })
const errors = (d: MatchDraft) => {
  const result = validateMatch(d)
  return result.ok ? {} : result.errors
}

test('a typical match is ready to store', () => {
  const result = validateMatch({ ...score({ ht: ['1', '0'], ft: ['2', '1'] }), temperatureF: '81' })
  expect(result.ok && result.values).toMatchObject({
    match_date: '2026-09-12',
    kickoff_at: Date.parse('2026-09-12T18:30:00Z'),
    home_team: 'Lakeside United',
    my_role_id: 1,
    league_id: null,
    ht_home: 1,
    ft_away: 1,
    et_home: null,
    temperature_f: 81,
  })
})

test('date, role and both teams are required; time is not', () => {
  expect(errors(draft({ date: '', myRoleId: '', home: ' ', away: '', time: '' }))).toEqual({
    date: 'Required',
    myRoleId: 'Required',
    home: 'Required',
    away: 'Required',
  })
  const result = validateMatch(draft({ time: '' }))
  expect(result.ok && result.values.kickoff_at).toBeNull()
})

test.each<[string, Scores, Record<string, string>]>([
  ['half a score', { ft: ['2', ''] }, { 'score.ft': 'Enter both scores or neither' }],
  ['not a number', { ft: ['2', 'x'] }, { 'score.ft': 'Enter whole numbers' }],
  ['fewer goals later', { ht: ['2', '0'], ft: ['1', '3'] }, { 'score.ft': 'Full time cannot be lower than half time' }],
  ['fewer in extra time', { ft: ['1', '1'], et: ['0', '1'] }, { 'score.et': 'Extra time cannot be lower than full time' }],
  ['extra time alone', { et: ['2', '1'] }, { 'score.et': 'Enter the full time score too' }],
  ['level penalties', { ft: ['1', '1'], pk: ['4', '4'] }, { 'score.pk': 'Penalties cannot end level' }],
  ['penalties after a win', { ft: ['2', '1'], pk: ['4', '3'] }, { 'score.pk': 'Penalties need a level score before them' }],
  ['penalties after extra time', { ft: ['1', '1'], et: ['2', '2'], pk: ['4', '3'] }, {}],
  ['only half time', { ht: ['1', '0'] }, {}],
])('score: %s', (_, scores, expected) => {
  expect(errors(score(scores))).toEqual(expected)
})

test('a match that stopped early says why', () => {
  for (const status of ['abandoned', 'suspended'] as const) {
    expect(errors(draft({ status }))).toEqual({ stoppageReason: 'Say why the match stopped' })
    expect(errors(draft({ status, stoppageReason: 'Lightning', stoppedMinute: '63' }))).toEqual({})
  }
  expect(errors(draft({ status: 'abandoned', stoppageReason: 'x', stoppedMinute: '200' }))).toEqual({
    stoppedMinute: 'Enter a minute from 0 to 150',
  })
})

test('crew: blank rows are ignored, incomplete and repeated ones are not', () => {
  const row = (name: string, roleId: string, email = '') => ({ name, roleId, email })
  const ok = validateMatch(draft({ crew: [row('', '2'), row(' Jordan Example ', '3', ' j@example.com ')] }))
  expect(ok.ok && ok.values.crew).toEqual([{ name: 'Jordan Example', roleId: 3, email: 'j@example.com', emailTyped: true }])
  expect(errors(draft({ crew: [row('A', ''), row('', '2', 'x@example.com'), row('B', '2'), row('b', '3')] }))).toEqual({
    'crew.0': 'Choose a role',
    'crew.1': 'Enter a name',
    'crew.3': 'Already in the crew',
  })
})

test('warnings do not block', () => {
  const result = validateMatch(score({ ft: ['2', '1'] }))
  if (!result.ok) throw new Error('should be valid')
  expect(matchWarnings(result.values, { sameSlot: 0, homeGoals: 0, awayGoals: 0, lapsed: [] })).toEqual([])
  expect(matchWarnings(result.values, { sameSlot: 0, homeGoals: 2, awayGoals: 1, lapsed: [] })).toEqual([])
  expect(matchWarnings(result.values, { sameSlot: 1, homeGoals: 1, awayGoals: 1, lapsed: [] })).toEqual([
    'Another match has the same date, time and field.',
    'The goals you entered add up to 1 : 1, but the score is 2 : 1.',
  ])
})
