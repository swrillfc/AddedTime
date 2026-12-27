import { blankToNull, type Checked, checked } from '@/domain/checked'

export const EVENT_TYPES = {
  card: 'Card',
  goal: 'Goal',
  substitution: 'Substitution',
  injury: 'Injury',
  incident: 'Incident',
} as const
export type EventType = keyof typeof EVENT_TYPES

/** In the order they are played. */
export const PERIODS = {
  PRE: 'Before the match',
  '1H': 'First half',
  HT: 'Half time',
  '2H': 'Second half',
  ET1: 'Extra time, first half',
  ET2: 'Extra time, second half',
  PK: 'Penalties',
  POST: 'After the match',
} as const
export type Period = keyof typeof PERIODS
const ORDER = Object.keys(PERIODS)

export const PERSON_KINDS = {
  player: 'Player',
  substitute: 'Substitute',
  team_official: 'Team official',
  other: 'Other',
} as const
export type PersonKind = keyof typeof PERSON_KINDS

export const GOAL_KINDS = {
  open_play: 'Open play',
  penalty: 'Penalty',
  free_kick: 'Free kick',
  own_goal: 'Own goal',
} as const
export type GoalKind = keyof typeof GOAL_KINDS

export const CARDS = { yellow: 'Yellow', red: 'Red' } as const
export type Card = keyof typeof CARDS
export type Side = 'home' | 'away'

export type EventDraft = {
  type: EventType
  period: string
  /** "38" or "45+2" */
  minute: string
  side: Side | ''
  personName: string
  personNumber: string
  personKind: PersonKind
  card: Card | ''
  codeId: string
  goalKind: string
  offName: string
  offNumber: string
  narrative: string
}

/** Named as the columns of `match_events`. */
export type EventValues = {
  type: EventType
  period: Period
  minute: number | null
  added_minute: number | null
  side: Side | null
  person_name: string | null
  /** Text, because 00 and 07 are real shirt numbers. */
  person_number: string | null
  person_kind: PersonKind
  card: Card | null
  misconduct_code_id: number | null
  goal_kind: GoalKind | null
  off_name: string | null
  off_number: string | null
  narrative: string | null
}
export type MatchEvent = EventValues & {
  id: number
  first_caution_id: number | null
  code: string | null
  codeLabel: string | null
}

export const emptyEvent = (type: EventType): EventDraft => ({
  type,
  period: '',
  minute: '',
  side: '',
  personName: '',
  personNumber: '',
  personKind: 'player',
  card: '',
  codeId: '',
  goalKind: type === 'goal' ? 'open_play' : '',
  offName: '',
  offNumber: '',
  narrative: '',
})

export const toDraft = (e: MatchEvent): EventDraft => ({
  type: e.type,
  period: e.period ?? '',
  minute: minuteLabel(e),
  side: e.side ?? '',
  personName: e.person_name ?? '',
  personNumber: e.person_number ?? '',
  personKind: e.person_kind,
  card: e.card ?? '',
  codeId: String(e.misconduct_code_id ?? ''),
  goalKind: e.goal_kind ?? '',
  offName: e.off_name ?? '',
  offNumber: e.off_number ?? '',
  narrative: e.narrative ?? '',
})

export function parseMinute(text: string): { minute: number; added: number | null } | null {
  const match = /^\s*(\d{1,3})\s*(?:\+\s*(\d{1,2})\s*)?$/.exec(text)
  if (!match) return null
  const minute = Number(match[1])
  const added = match[2] === undefined ? null : Number(match[2])
  return minute <= 150 && (added ?? 0) <= 60 ? { minute, added } : null
}

export const minuteLabel = ({ minute, added_minute }: Pick<EventValues, 'minute' | 'added_minute'>) =>
  minute === null ? '' : added_minute === null ? String(minute) : `${minute}+${added_minute}`

/** When a minute falls, or '' if it cannot be told. */
export function guessPeriod(text: string, halfMinutes: number): Period | '' {
  const at = parseMinute(text)
  if (!at) return ''
  if (at.minute <= halfMinutes) return '1H'
  if (at.minute <= halfMinutes * 2) return '2H'
  const extra = at.minute - halfMinutes * 2
  return extra <= 15 ? 'ET1' : extra <= 30 ? 'ET2' : ''
}

export function validateEvent(draft: EventDraft, codes: { id: number; card?: unknown }[]): Checked<EventValues> {
  const { type } = draft
  const errors: Record<string, string> = {}
  const at = parseMinute(draft.minute)
  if (draft.minute.trim() && !at) errors.minute = 'Enter a minute, such as 38 or 45+2'
  if (!(draft.period in PERIODS)) errors.period = 'Choose when'

  const isCard = type === 'card'
  if (!draft.side && type !== 'injury' && type !== 'incident') errors.side = 'Choose a team'
  if (isCard) {
    if (!draft.card) errors.card = 'Choose a card'
    else if (!draft.codeId) errors.codeId = 'Choose a reason'
    else if (codes.find((c) => String(c.id) === draft.codeId)?.card !== draft.card)
      errors.codeId = `Choose a reason for a ${draft.card} card`
  }

  const nobody = (number: string, name: string) => !number.trim() && !name.trim()
  if (type !== 'goal' && type !== 'incident' && nobody(draft.personNumber, draft.personName))
    errors.personNumber = 'Enter a number or a name'
  if (type === 'substitution' && nobody(draft.offNumber, draft.offName)) errors.offNumber = 'Enter a number or a name'
  if (type === 'incident' && !draft.narrative.trim()) errors.narrative = 'Say what happened'

  return checked(
    {
      type,
      period: draft.period as Period,
      minute: at?.minute ?? null,
      added_minute: at?.added ?? null,
      side: draft.side || null,
      person_name: blankToNull(draft.personName),
      person_number: blankToNull(draft.personNumber),
      person_kind: draft.personKind,
      card: isCard && draft.card ? draft.card : null,
      misconduct_code_id: isCard && draft.codeId ? Number(draft.codeId) : null,
      goal_kind: type === 'goal' && draft.goalKind ? (draft.goalKind as GoalKind) : null,
      off_name: type === 'substitution' ? blankToNull(draft.offName) : null,
      off_number: type === 'substitution' ? blankToNull(draft.offNumber) : null,
      narrative: blankToNull(draft.narrative),
    },
    errors,
  )
}

type Person = Pick<EventValues, 'side' | 'person_name' | 'person_number'>

/** Same team and number; the name decides only when neither has a number. */
export function samePlayer(a: Person, b: Person): boolean {
  if (a.side !== b.side) return false
  if (a.person_number !== null || b.person_number !== null) return a.person_number === b.person_number
  return a.person_name !== null && a.person_name.toLocaleLowerCase() === b.person_name?.toLocaleLowerCase()
}

/** The earlier yellow that makes this one a second caution, unless the player is already off. */
export function firstCaution(events: MatchEvent[], card: EventValues): MatchEvent | null {
  if (card.card !== 'yellow') return null
  const cards = sortEvents(events).filter((e) => e.card && samePlayer(e, card))
  return cards.some((e) => e.card === 'red') ? null : (cards[0] ?? null)
}

export function goalTally(events: Pick<MatchEvent, 'type' | 'side' | 'goal_kind' | 'period'>[]) {
  const tally = { home: 0, away: 0 }
  for (const { type, side, goal_kind, period } of events) {
    if (type !== 'goal' || !side || period === 'PK') continue
    tally[goal_kind === 'own_goal' ? (side === 'home' ? 'away' : 'home') : side]++
  }
  return tally
}

type Moment = Pick<EventValues, 'period' | 'minute' | 'added_minute'>
export const compareMoments = (a: Moment, b: Moment) =>
  ORDER.indexOf(a.period) - ORDER.indexOf(b.period) ||
  (a.minute ?? 999) - (b.minute ?? 999) ||
  (a.added_minute ?? 0) - (b.added_minute ?? 0)

export const sortEvents = <T extends Moment & { id: number }>(events: T[]): T[] =>
  [...events].sort((a, b) => compareMoments(a, b) || a.id - b.id)

export const personLabel = (number: string | null, name: string | null) =>
  [number !== null && `#${number}`, name].filter(Boolean).join(' ')
