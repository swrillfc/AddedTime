import {
  emptyEvent,
  type EventDraft,
  firstCaution,
  goalTally,
  guessPeriod,
  type MatchEvent,
  parseMinute,
  personLabel,
  samePlayer,
  sortEvents,
  validateEvent,
} from './events'

const codes = [
  { id: 1, card: 'yellow', code: 'UB', label: 'Unsporting behaviour' },
  { id: 6, card: 'red', code: 'SFP', label: 'Serious foul play' },
]
const event = (over: Partial<MatchEvent> = {}): MatchEvent => ({
  id: 1,
  type: 'card',
  period: '1H',
  minute: 38,
  added_minute: null,
  side: 'home',
  person_name: null,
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
const card = (over: Partial<EventDraft> = {}): EventDraft => ({
  ...emptyEvent('card'),
  period: '1H',
  minute: '38',
  side: 'home',
  personNumber: '7',
  card: 'yellow',
  codeId: '1',
  ...over,
})
const errors = (draft: EventDraft) => {
  const result = validateEvent(draft, codes)
  return result.ok ? {} : result.errors
}

test.each([
  ['38', { minute: 38, added: null }],
  ['45+2', { minute: 45, added: 2 }],
  [' 90 + 4 ', { minute: 90, added: 4 }],
  ['0', { minute: 0, added: null }],
  ['abc', null],
  ['45+', null],
  ['-3', null],
  ['151', null],
])('minute %s', (text, expected) => expect(parseMinute(text)).toEqual(expected))

test('the period follows from the minute and the half length', () => {
  expect(guessPeriod('38', 40)).toBe('1H')
  expect(guessPeriod('40+2', 40)).toBe('1H')
  expect(guessPeriod('41', 40)).toBe('2H')
  expect(guessPeriod('80+3', 40)).toBe('2H')
  expect(guessPeriod('85', 40)).toBe('ET1')
  expect(guessPeriod('x', 40)).toBe('')
})

test('a card needs a team, colour, matching reason, and a name or number', () => {
  expect(errors(card())).toEqual({})
  expect(errors({ ...emptyEvent('card'), period: '1H' })).toEqual({
    side: 'Choose a team',
    card: 'Choose a card',
    personNumber: 'Enter a number or a name',
  })
  expect(errors(card({ codeId: '' }))).toEqual({ codeId: 'Choose a reason' })
  expect(errors(card({ codeId: '6' }))).toEqual({ codeId: 'Choose a reason for a yellow card' })
  expect(errors(card({ minute: '45+' }))).toEqual({ minute: 'Enter a minute, such as 38 or 45+2' })
  expect(errors(card({ period: '' }))).toEqual({ period: 'Choose when' })
})

test('other events ask only for what they need', () => {
  expect(errors({ ...emptyEvent('goal'), period: '1H' })).toEqual({ side: 'Choose a team' })
  expect(errors({ ...emptyEvent('incident'), period: 'HT' })).toEqual({ narrative: 'Say what happened' })
  expect(errors({ ...emptyEvent('injury'), period: '2H' })).toEqual({ personNumber: 'Enter a number or a name' })
  expect(errors({ ...emptyEvent('substitution'), period: '2H', side: 'away' })).toEqual({
    personNumber: 'Enter a number or a name',
    offNumber: 'Enter a number or a name',
  })
})

test('numbers are text: 7, 07 and 00 are three players', () => {
  const [seven, zeroSeven, zeroes] = ['7', '07', '00'].map((n) => event({ person_number: n }))
  expect(samePlayer(seven, zeroSeven)).toBe(false)
  expect(samePlayer(zeroSeven, zeroes)).toBe(false)
  expect(samePlayer(seven, event({ person_number: '7', person_name: 'Someone' }))).toBe(true)
  expect(samePlayer(seven, event({ side: 'away' }))).toBe(false)
  const result = validateEvent(card({ personNumber: '00' }), codes)
  expect(result.ok && result.values.person_number).toBe('00')
})

test('without numbers, the name decides', () => {
  const coach = event({ person_number: null, person_name: 'Coach Example', person_kind: 'team_official' })
  expect(samePlayer(coach, { ...coach, person_name: 'coach example' })).toBe(true)
  expect(samePlayer(coach, { ...coach, person_number: '7' })).toBe(false)
  expect(samePlayer({ ...coach, person_name: null }, { ...coach, person_name: null })).toBe(false)
})

test('a second yellow finds the first, unless the player is already off', () => {
  const second = validateEvent(card({ minute: '67', period: '2H' }), codes)
  if (!second.ok) throw new Error('should be valid')
  const first = event({ id: 5 })
  expect(firstCaution([event({ id: 4, person_number: '9' }), first], second.values)).toBe(first)
  expect(firstCaution([], second.values)).toBeNull()
  expect(firstCaution([first, event({ id: 6, card: 'red' })], second.values)).toBeNull()
  expect(firstCaution([first], { ...second.values, card: 'red' })).toBeNull()
})

test('own goals count for the other side, and kicks from the mark do not count', () => {
  const goal = (side: 'home' | 'away', goal_kind: MatchEvent['goal_kind'], period: MatchEvent['period'] = '1H') =>
    event({ type: 'goal', card: null, side, goal_kind, period })
  expect(goalTally([goal('home', 'open_play'), goal('home', 'own_goal'), goal('away', 'penalty', 'PK'), event()])).toEqual({
    home: 1,
    away: 1,
  })
})

test('order is period, minute, added time, then entry', () => {
  const at = (id: number, period: MatchEvent['period'], minute: number | null, added_minute: number | null = null) =>
    event({ id, period, minute, added_minute })
  const events = [at(1, '2H', 46), at(2, '1H', 45, 2), at(3, 'HT', null), at(4, '1H', 45), at(5, '1H', 45), at(6, 'PRE', null)]
  expect(sortEvents(events).map((e) => e.id)).toEqual([6, 4, 5, 2, 3, 1])
})

test('people read as number, then name', () => {
  expect(personLabel('7', 'Morgan Pretend')).toBe('#7 Morgan Pretend')
  expect(personLabel('7', null)).toBe('#7')
  expect(personLabel(null, 'Coach')).toBe('Coach')
})
