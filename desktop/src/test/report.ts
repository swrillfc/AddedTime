import type { MatchEvent } from '@/domain/matches/events'
import { STANDARD } from '@/domain/reports/definition'
import type { MatchFacts, ReportContent } from '@/domain/reports/facts'

export const testEvent = (over: Partial<MatchEvent> & { id: number }): MatchEvent => ({
  type: 'card',
  period: '1H',
  minute: 38,
  added_minute: null,
  side: 'away',
  person_name: 'Morgan Pretend',
  person_number: '7',
  person_kind: 'player',
  card: 'yellow',
  misconduct_code_id: 1,
  goal_kind: null,
  off_name: null,
  off_number: null,
  narrative: null,
  first_caution_id: null,
  code: 'UB',
  codeLabel: 'Unsporting behaviour',
  ...over,
})
const card = testEvent
const goal = (over: Partial<MatchEvent> & { id: number }) =>
  testEvent({ type: 'goal', card: null, misconduct_code_id: null, code: null, codeLabel: null, goal_kind: 'open_play', ...over })

/** The match in docs/superpowers/specs/sample-report. */
export const sampleFacts = (over: Partial<MatchFacts> = {}): MatchFacts => ({
  gameNumber: '20418',
  status: 'completed',
  date: '2026-09-12',
  kickoffAt: Date.parse('2026-09-12T18:30:00Z'),
  timeZone: 'America/New_York',
  home: 'Lakeside United',
  away: 'Ridgeview FC',
  league: { id: 1, name: 'Piedmont Youth League' },
  ageGroup: { id: 5, name: 'U16 Boys' },
  venue: { id: 1, name: 'Example Park' },
  field: { id: 1, name: 'Field 3' },
  surface: 'grass',
  halfMinutes: { value: 40, own: false },
  score: { ht: { home: 1, away: 0 }, ft: { home: 2, away: 1 }, et: null, pk: null },
  weather: 'Clear',
  temperatureF: 81,
  fieldConditions: 'Good, slightly firm',
  stoppageReason: null,
  stoppedMinute: null,
  officials: [
    { id: 0, name: 'Alex Sample', email: 'alex@example.com', role: { id: 1, name: 'Centre Referee' } },
    { id: 1, name: 'Jordan Example', email: 'jordan@example.com', role: { id: 2, name: 'Assistant Referee 1' } },
    { id: 2, name: 'Casey Placeholder', email: 'casey@example.com', role: { id: 3, name: 'Assistant Referee 2' } },
  ],
  events: [
    goal({ id: 1, minute: 23, side: 'home', person_number: '9', person_name: 'Sam Fictional' }),
    card({ id: 2 }),
    card({
      id: 3,
      minute: 40,
      added_minute: 2,
      side: 'home',
      person_number: '4',
      person_name: 'Taylor Notreal',
      misconduct_code_id: 3,
      code: 'D',
      codeLabel: 'Delaying the restart of play',
    }),
    goal({ id: 4, period: '2H', minute: 58, person_number: '11', person_name: 'Drew Invented', goal_kind: 'penalty' }),
    card({ id: 5, period: '2H', minute: 67, misconduct_code_id: 2, code: 'DT', codeLabel: 'Dissent by word or action' }),
    card({
      id: 6,
      period: '2H',
      minute: 67,
      card: 'red',
      misconduct_code_id: 12,
      code: '2CT',
      codeLabel: 'Second caution in the same match',
      first_caution_id: 2,
      narrative: 'The player threw the ball down and shouted. The player left without further incident.',
    }),
    goal({ id: 7, period: '2H', minute: 74, side: 'home', person_number: '14', person_name: 'Riley Madeup', goal_kind: 'free_kick' }),
  ],
  ...over,
})

export const sampleContent = (
  facts: Partial<MatchFacts> = {},
  values: Record<string, string> = { comments: 'Both teams checked in on time.' },
): ReportContent => ({ definition: STANDARD, facts: sampleFacts(facts), values })
