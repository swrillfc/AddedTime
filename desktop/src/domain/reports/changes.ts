import { CARDS, type MatchEvent, PERIODS, PERSON_KINDS } from '@/domain/matches/events'
import type { ScoreKey } from '@/domain/matches/match'
import { STATUSES, SURFACES } from '@/domain/matches/values'
import { formatDateLong, formatTime } from '@/domain/time'
import type { MatchFacts, Named, ReportContent } from './facts'
import {
  codeText,
  eventTitle,
  goalText,
  lengthText,
  pair,
  playerText,
  valueText,
  venueText,
  weatherText,
  whenText,
} from './words'

/** One line of a changelog. A null `before` means added; a null `after` means removed. */
export type Change = { item: string; before: string | null; after: string | null }

const SCORE_NAMES: Record<ScoreKey, string> = {
  ht: 'Half time score',
  ft: 'Full time score',
  et: 'Score after extra time',
  pk: 'Penalties',
}

/** What a reader of both reports would see as different, apart from names edited in Settings. */
export function diffReports(before: ReportContent, after: ReportContent): Change[] {
  return [
    ...diffMatch(before.facts, after.facts),
    ...diffOfficials(before.facts, after.facts),
    ...diffEvents(before.facts, after.facts),
    ...diffValues(before, after),
  ]
}

function diffMatch(b: MatchFacts, a: MatchFacts): Change[] {
  const changes: Change[] = []
  const text = (item: string, read: (f: MatchFacts) => string | null | undefined) => {
    const [before, after] = [read(b) || null, read(a) || null]
    if (before !== after) changes.push({ item, before, after })
  }
  const named = (item: string, read: (f: MatchFacts) => Named | null, show = (f: MatchFacts) => read(f)?.name) => {
    if (read(b)?.id !== read(a)?.id) text(item, show)
  }
  text('Status', (f) => STATUSES[f.status])
  text('Date', (f) => formatDateLong(f.date))
  text('Kickoff', (f) => f.kickoffAt !== null && formatTime(f.kickoffAt, f.timeZone) || null)
  text('Home team', (f) => f.home)
  text('Away team', (f) => f.away)
  for (const key of Object.keys(SCORE_NAMES) as ScoreKey[]) text(SCORE_NAMES[key], (f) => pair(f.score[key]))
  text('Reason it stopped', (f) => f.stoppageReason)
  text('Minute it stopped', (f) => f.stoppedMinute?.toString())
  named('League', (f) => f.league)
  named('Age group', (f) => f.ageGroup)
  text('Game number', (f) => f.gameNumber)
  named('Field', (f) => f.field, venueText)
  text('Surface', (f) => f.surface && (SURFACES[f.surface as keyof typeof SURFACES] ?? f.surface))
  // The usual length of the age group, edited in Settings, is not a change to this match.
  if (b.halfMinutes?.own || a.halfMinutes?.own || b.ageGroup?.id !== a.ageGroup?.id) text('Length', lengthText)
  text('Weather', weatherText)
  text('Field conditions', (f) => f.fieldConditions)
  return changes
}

function diffOfficials({ officials: before }: MatchFacts, { officials: after }: MatchFacts): Change[] {
  const changes: Change[] = []
  const removed = before.filter((o) => !after.some((x) => x.id === o.id))
  const added = after.filter((o) => !before.some((x) => x.id === o.id))
  for (const official of after) {
    const was = before.find((o) => o.id === official.id)
    if (was && was.role.id !== official.role.id)
      changes.push({ item: `Role of ${official.name}`, before: was.role.name, after: official.role.name })
  }
  for (const gone of removed) {
    // Someone else in the same role reads as one change.
    const i = added.findIndex((o) => o.role.id === gone.role.id)
    const [instead] = i < 0 ? [] : added.splice(i, 1)
    changes.push({ item: gone.role.name, before: gone.name, after: instead?.name ?? null })
  }
  for (const official of added) changes.push({ item: official.role.name, before: null, after: official.name })
  return changes
}

const whatText = (e: MatchEvent) => (e.type === 'card' ? codeText(e) : goalText(e))
const summary = (e: MatchEvent) => [playerText(e), whatText(e), e.narrative].filter(Boolean).join('; ') || 'No details'

function diffEvents(b: MatchFacts, a: MatchFacts): Change[] {
  const changes: Change[] = []
  for (const event of b.events) {
    const now = a.events.find((e) => e.id === event.id)
    const item = eventTitle(event, b)
    if (!now) {
      changes.push({ item, before: summary(event), after: null })
      continue
    }
    const parts: [string, string][] = []
    const part = (changed: boolean, read: (e: MatchEvent, f: MatchFacts) => string | null) => {
      if (changed) parts.push([read(event, b) || 'none', read(now, a) || 'none'])
    }
    const sameMinute = whenText(event) === whenText(now)
    part(!sameMinute, whenText)
    part(sameMinute && event.period !== now.period, (e) => PERIODS[e.period])
    part(event.side !== now.side, (e, f) => e.side && f[e.side])
    part(event.person_number !== now.person_number || event.person_name !== now.person_name, playerText)
    part(event.person_kind !== now.person_kind, (e) => PERSON_KINDS[e.person_kind])
    part(event.card !== now.card, (e) => e.card && CARDS[e.card])
    part(event.misconduct_code_id !== now.misconduct_code_id || event.goal_kind !== now.goal_kind, whatText)
    part(event.narrative !== now.narrative, (e) => e.narrative)
    if (parts.length)
      changes.push({ item, before: parts.map((p) => p[0]).join('; '), after: parts.map((p) => p[1]).join('; ') })
  }
  for (const event of a.events)
    if (!b.events.some((e) => e.id === event.id))
      changes.push({ item: eventTitle(event, a), before: null, after: summary(event) })
  return changes
}

function diffValues(before: ReportContent, after: ReportContent): Change[] {
  const fields = (c: ReportContent) => c.definition.sections.flatMap((s) => s.fields)
  const all = new Map([...fields(before), ...fields(after)].map((f) => [f.id, f]))
  return [...all.values()]
    .map((field) => ({
      item: field.label,
      before: valueText(field, before.values[field.id]) || null,
      after: valueText(field, after.values[field.id]) || null,
    }))
    .filter((c) => c.before !== c.after)
}
