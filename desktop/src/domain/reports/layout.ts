import { type MatchEvent, minuteLabel, PERIODS } from '@/domain/matches/events'
import { STATUSES, SURFACES } from '@/domain/matches/values'
import { formatDateLong, formatTime } from '@/domain/time'
import type { ReportContent } from './facts'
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

export type Block = {
  /** Lets the PDF give each table its own column widths. */
  id: 'officials' | 'goals' | 'cards' | 'write-up' | 'injuries' | 'section'
  heading: string
  table?: { head: string[]; rows: string[][] }
  paragraphs: string[]
}
export type Layout = {
  title: string
  subtitle: string
  home: string
  away: string
  score: string
  scoreNote: string
  /** Two columns, side by side on paper. */
  facts: [string, string][][]
  blocks: Block[]
}

/** What the report says and in which order. The text and the PDF both print this. */
export function layoutReport({ definition, facts, values }: ReportContent): Layout {
  const { ht, ft, et, pk } = facts.score
  const events = (which: (e: MatchEvent) => boolean) => facts.events.filter(which)
  const when = (e: MatchEvent) => minuteLabel(e) || PERIODS[e.period]
  const team = (e: MatchEvent) => (e.side ? facts[e.side] : '')
  const filled = (rows: [string, string | null | undefined | false][]) =>
    rows.filter((row): row is [string, string] => !!row[1])

  const goals = events((e) => e.type === 'goal')
  const cards = events((e) => e.type === 'card')
  const other = events((e) => e.type === 'injury' || e.type === 'incident')
  const stopped = facts.stoppedMinute !== null && `, minute ${facts.stoppedMinute}`
  const early = facts.status === 'abandoned' || facts.status === 'suspended'

  const blocks: Block[] = [
    {
      id: 'officials',
      heading: 'Officials',
      table: {
        head: ['Role', 'Name', 'Email'],
        rows: facts.officials.map((o) => [o.role.name, o.name, o.email ?? '']),
      },
      paragraphs: [],
    },
  ]
  if (goals.length)
    blocks.push({
      id: 'goals',
      heading: 'Goals',
      table: {
        head: ['Minute', 'Team', 'Player', 'Type'],
        rows: goals.map((e) => [when(e), team(e), playerText(e), goalText(e)]),
      },
      paragraphs: [],
    })
  blocks.push({
    id: 'cards',
    heading: 'Cautions and send-offs',
    table: {
      head: ['Minute', 'Team', 'Player', 'Card', 'Reason'],
      rows: cards.map((e) => [when(e), team(e), playerText(e), e.card === 'red' ? 'Red' : 'Yellow', codeText(e)]),
    },
    paragraphs: cards
      .filter((e) => e.card === 'yellow' && e.narrative)
      .map((e) => `${eventTitle(e, facts)}: ${e.narrative}`),
  })
  for (const e of cards.filter((c) => c.card === 'red'))
    blocks.push({
      id: 'write-up',
      heading: `Send-off report: ${[team(e), playerText(e)].filter(Boolean).join(' ')}, ${whenText(e)}`,
      paragraphs: [e.narrative ?? 'No narrative.'],
    })
  blocks.push({
    id: 'injuries',
    heading: 'Injuries and incidents',
    paragraphs: other.length
      ? other.map((e) => `${eventTitle(e, facts)}${e.narrative ? `: ${e.narrative}` : ''}`)
      : ['None reported.'],
  })
  for (const section of definition.sections) {
    const answers = section.fields.map((f) => [f.label, valueText(f, values[f.id])]).filter(([, value]) => value)
    if (!answers.length) continue
    // A single long text needs no label under its own heading.
    const plain = section.fields.length === 1 && section.fields[0].kind === 'long_text'
    blocks.push({
      id: 'section',
      heading: section.title,
      paragraphs: answers.map(([label, value]) => (plain ? value : `${label}: ${value}`)),
    })
  }

  const notes = [ht && `half time ${pair(ht)}`, et && ft && `full time ${pair(ft)}`, pk && `penalties ${pair(pk)}`]
    .filter(Boolean)
    .join(', ')

  return {
    title: 'Match Report',
    subtitle: [facts.league?.name, facts.ageGroup?.name, facts.gameNumber && `game ${facts.gameNumber}`]
      .filter(Boolean)
      .join(', '),
    home: facts.home,
    away: facts.away,
    score: pair(et ?? ft) ?? 'vs.',
    scoreNote: notes.charAt(0).toUpperCase() + notes.slice(1),
    facts: [
      filled([
        ['Date', formatDateLong(facts.date)],
        ['Kickoff', facts.kickoffAt !== null && formatTime(facts.kickoffAt, facts.timeZone)],
        ['Venue', venueText(facts)],
        ['Surface', facts.surface && (SURFACES[facts.surface as keyof typeof SURFACES] ?? facts.surface)],
      ]),
      filled([
        ['Status', `${STATUSES[facts.status]}${(early && stopped) || ''}`],
        ['Reason', facts.stoppageReason],
        ['Length', lengthText(facts)],
        ['Weather', weatherText(facts)],
        ['Field', facts.fieldConditions],
      ]),
    ],
    blocks,
  }
}
