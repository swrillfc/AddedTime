import { sampleContent, sampleFacts, testEvent } from '@/test/report'
import { diffReports } from './changes'
import type { MatchFacts } from './facts'

const before = sampleContent()
const diff = (facts: Partial<MatchFacts>, values?: Record<string, string>) => diffReports(before, sampleContent(facts, values))
const facts = sampleFacts()
const editEvent = (id: number, over: object) => ({ events: facts.events.map((e) => (e.id === id ? { ...e, ...over } : e)) })

test('nothing changed', () => {
  expect(diff({})).toEqual([])
})

test('a corrected card code is one change', () => {
  const over = { misconduct_code_id: 9, code: 'FRD', codeLabel: 'Failure to respect the required distance' }
  expect(diff(editEvent(3, over))).toEqual([
    {
      item: 'Caution, Lakeside United #4, minute 40+2',
      before: 'D: Delaying the restart of play',
      after: 'FRD: Failure to respect the required distance',
    },
  ])
})

test('several corrections to one event are still one change', () => {
  expect(diff(editEvent(3, { minute: 41, added_minute: null, period: '2H', person_number: '5' }))).toEqual([
    { item: 'Caution, Lakeside United #4, minute 40+2', before: 'minute 40+2; #4 Taylor Notreal', after: 'minute 41; #5 Taylor Notreal' },
  ])
})

test('added and removed events', () => {
  const goal = testEvent({ ...facts.events[3], id: 9, minute: 80 })
  expect(diff({ events: [...facts.events, goal] })).toEqual([
    { item: 'Goal, Ridgeview FC #11, minute 80', before: null, after: '#11 Drew Invented; Penalty' },
  ])
  expect(diff({ events: facts.events.filter((e) => e.id !== 3) })).toEqual([
    {
      item: 'Caution, Lakeside United #4, minute 40+2',
      before: '#4 Taylor Notreal; D: Delaying the restart of play',
      after: null,
    },
  ])
})

test.each<[string, Partial<MatchFacts>, object]>([
  ['score', { score: { ...facts.score, ft: { home: 2, away: 2 } } }, { item: 'Full time score', before: '2 : 1', after: '2 : 2' }],
  ['kickoff', { kickoffAt: facts.kickoffAt! + 1800000 }, { item: 'Kickoff', before: '2:30 PM', after: '3:00 PM' }],
  ['status', { status: 'forfeit' }, { item: 'Status', before: 'Completed', after: 'Forfeit' }],
  ['weather', { weather: null, temperatureF: null }, { item: 'Weather', before: 'Clear, 81°F', after: null }],
  ['league', { league: { id: 2, name: 'Other League' } }, { item: 'League', before: 'Piedmont Youth League', after: 'Other League' }],
  [
    'role of a crew member',
    { officials: [facts.officials[0], { ...facts.officials[1], role: { id: 9, name: '4th Official' } }, facts.officials[2]] },
    { item: 'Role of Jordan Example', before: 'Assistant Referee 1', after: '4th Official' },
  ],
  [
    'a different person in the same role',
    { officials: [facts.officials[0], { ...facts.officials[1], id: 7, name: 'Robin New' }, facts.officials[2]] },
    { item: 'Assistant Referee 1', before: 'Jordan Example', after: 'Robin New' },
  ],
  ['one fewer official', { officials: facts.officials.slice(0, 2) }, { item: 'Assistant Referee 2', before: 'Casey Placeholder', after: null }],
])('one change for: %s', (_, over, expected) => {
  expect(diff(over)).toEqual([expected])
})

test('a new date is one change, though the kickoff moves with it', () => {
  expect(diff({ date: '2026-09-13', kickoffAt: Date.parse('2026-09-13T18:30:00Z') })).toEqual([
    { item: 'Date', before: 'September 12, 2026', after: 'September 13, 2026' },
  ])
})

test('comments', () => {
  expect(diff({}, { comments: 'New text' })).toEqual([
    { item: 'Comments', before: 'Both teams checked in on time.', after: 'New text' },
  ])
  expect(diff({}, {})).toEqual([{ item: 'Comments', before: 'Both teams checked in on time.', after: null }])
})

test('names edited in Settings are not changes to the report', () => {
  const renamed = <T extends { id: number }>(x: T | null) => x && { ...x, name: 'Renamed' }
  expect(
    diff({
      league: renamed(facts.league),
      ageGroup: renamed(facts.ageGroup),
      venue: renamed(facts.venue),
      field: renamed(facts.field),
      halfMinutes: { value: 45, own: false },
      officials: facts.officials.map((o) => ({ ...o, name: `${o.name} Jr.`, email: 'new@example.com', role: renamed(o.role)! })),
      events: facts.events.map((e) => ({ ...e, codeLabel: e.codeLabel && 'Reworded' })),
    }),
  ).toEqual([])
})
