import { GOAL_KINDS, type MatchEvent, minuteLabel, PERIODS, personLabel } from '@/domain/matches/events'
import type { ReportField } from './definition'
import type { MatchFacts } from './facts'

// How the parts of a match read in a report, wherever they appear.

type Teams = Pick<MatchFacts, 'home' | 'away'>

export const pair = (score: { home: number; away: number } | null) => score && `${score.home} : ${score.away}`

export const whenText = (e: MatchEvent) => (e.minute === null ? PERIODS[e.period].toLowerCase() : `minute ${minuteLabel(e)}`)

/** The team, and the number or else the name: "Lakeside United #4" */
export const whoText = (e: MatchEvent, teams: Teams) =>
  [e.side && teams[e.side], e.person_number ? `#${e.person_number}` : e.person_name].filter(Boolean).join(' ')

const NAMES = { goal: 'Goal', substitution: 'Substitution', injury: 'Injury', incident: 'Incident' }
export const eventName = (e: MatchEvent) =>
  e.type === 'card' ? (e.card === 'red' ? 'Send-off' : 'Caution') : NAMES[e.type]

/** "Caution, Lakeside United #4, minute 40+2" */
export const eventTitle = (e: MatchEvent, teams: Teams) =>
  [eventName(e), whoText(e, teams), whenText(e)].filter(Boolean).join(', ')

export const playerText = (e: MatchEvent) => {
  const person = personLabel(e.person_number, e.person_name)
  return e.person_kind === 'team_official' || e.person_kind === 'substitute'
    ? `${person} (${e.person_kind.replace('_', ' ')})`
    : person
}

export const codeText = (e: MatchEvent) => (e.code ? `${e.code}: ${e.codeLabel}` : '')
export const goalText = (e: MatchEvent) => (e.goal_kind ? GOAL_KINDS[e.goal_kind] : '')

export const weatherText = (f: MatchFacts) =>
  [f.weather, f.temperatureF !== null && `${f.temperatureF}°F`].filter(Boolean).join(', ')
export const venueText = (f: MatchFacts) => [f.venue?.name, f.field?.name].filter(Boolean).join(', ')
export const lengthText = (f: MatchFacts) => (f.halfMinutes ? `Two ${f.halfMinutes.value} minute halves` : '')

export const valueText = (field: ReportField, value: string | undefined) =>
  field.kind === 'yes_no' ? ({ yes: 'Yes', no: 'No' }[value ?? ''] ?? '') : (value ?? '').trim()
