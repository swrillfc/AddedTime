import { count, formatCents } from '@/lib/format'
import {
  type Grouping,
  GROUPINGS,
  groupOf,
  groups,
  type InsightCard,
  type InsightMatch,
  known,
  mean,
  reasonOf,
  reasons,
} from './insights'
import { addMonths } from './registrations'

/**
 * The model never answers a question itself: a small one gets numbers wrong.
 * It only fills in these fields, from choices the app gives it, and the app counts.
 */
export type AskField = { name: string; description: string; /** Null is free text. */ choices: string[] | null }

const MEASURES = [
  'matches',
  'yellow cards',
  'red cards',
  'goals',
  'pay',
  'pay after driving',
  'days to be paid',
  'something else',
] as const
type Measure = Exclude<(typeof MEASURES)[number], 'something else'>
type Period = { name: string; from: string; to: string }
type Query = {
  measure: Measure
  by: Grouping | 'month' | null
  period: Period | null
  is: [Grouping, string][]
  reason: string | null
  team: string | null
}
const KEYS = Object.keys(GROUPINGS) as Grouping[]
/** The model has room for about 4,000 words of question and choices together. */
const MOST = 25

const ABOUT: Record<Grouping, string> = {
  league: 'Only this league or tournament',
  ageGroup: 'Only this age group, such as U17',
  role: 'Only matches in this role. CR is the centre, AR an assistant, 4th the fourth official',
  assigner: 'Only matches from this assigner',
  venue: 'Only this venue or park',
  surface: 'Only this playing surface',
  conditions: 'Only this weather',
  start: 'Only kickoffs at this time of day',
}

export const INSTRUCTIONS = `You turn a football referee's question about their own matches into search settings.
Do not answer the question. Set only what the question names, and leave every other setting at "any", "none" or "all time".
"Which" or "what kind of" asks for a breakdown. A caution is a yellow card, a send-off is a red card.
If the question is not about counting these things, the measure is "something else".`

export type Fields = AskField[] & { periods?: Period[] }

export function askFields(matches: InsightMatch[], cards: InsightCard[], seasons: Period[], today: string): Fields {
  const month = (first: string, name: string): Period => ({ name, from: first, to: `${first.slice(0, 8)}31` })
  const year = (y: number | string, name = String(y)): Period => ({ name, from: `${y}-01-01`, to: `${y}-12-31` })
  const first = `${today.slice(0, 8)}01`
  const thisYear = Number(today.slice(0, 4))
  const years = [...new Set(matches.map((m) => m.date.slice(0, 4)))].sort().reverse()
  const periods = [
    year(thisYear, 'this year'),
    year(thisYear - 1, 'last year'),
    month(first, 'this month'),
    month(addMonths(first, -1), 'last month'),
    ...years.map((y) => year(y)),
    ...seasons,
  ]
  const filters = KEYS.flatMap((key): AskField[] => {
    const names = [...groups(matches, key)]
      .filter(([name]) => name !== null)
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, MOST)
      .map(([name]) => name!)
    return names.length ? [{ name: key, description: ABOUT[key], choices: ['any', ...names] }] : []
  })
  const why = reasons(cards)
    .map((r) => r.name)
    .slice(0, MOST)
  const fields: Fields = [
    { name: 'measure', description: 'What the question asks for', choices: [...MEASURES] },
    { name: 'breakdown', description: 'Compare by this', choices: ['none', 'Month', ...Object.values(GROUPINGS)] },
    { name: 'period', description: 'Which dates', choices: ['all time', ...new Set(periods.map((p) => p.name))] },
    ...filters,
    ...(why.length ? [{ name: 'reason', description: 'Only cards for this offence', choices: ['any', ...why] }] : []),
    { name: 'team', description: 'The team named in the question, or "none"', choices: null },
  ]
  return Object.assign(fields, { periods })
}

/** Null if the question is not one the app can count. Whatever is not among the choices is ignored. */
export function readQuery(raw: Record<string, string>, fields: Fields): Query | null {
  const chosen = (name: string) => {
    const value = raw[name]
    return fields
      .find((f) => f.name === name)
      ?.choices?.slice(name === 'measure' ? 0 : 1)
      .includes(value)
      ? value
      : null
  }
  const measure = chosen('measure') as (typeof MEASURES)[number] | null
  if (!measure || measure === 'something else') return null
  const by = chosen('breakdown')
  const team = raw.team?.trim()
  return {
    measure,
    by: by === 'Month' ? 'month' : (KEYS.find((k) => GROUPINGS[k] === by) ?? null),
    period: fields.periods?.find((p) => p.name === chosen('period')) ?? null,
    is: KEYS.flatMap((key): [Grouping, string][] => {
      const value = chosen(key)
      return value ? [[key, value]] : []
    }),
    reason: measure === 'yellow cards' || measure === 'red cards' ? chosen('reason') : null,
    team: team && !/^(none|any|null|n\/a)$/i.test(team) ? team : null,
  }
}

export type AskRow = { name: string; matches: number; total: string | null; average: string | null }
export type Answer = {
  headline: string
  /** What was left in, for the reader to check. */ counted: string[]
  rows: AskRow[] | null
}

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function answer(query: Query, matches: InsightMatch[], cards: InsightCard[]): Answer {
  const { measure, by, period, is, reason, team } = query
  const has = (name: string) => name.toLowerCase().includes(team!.toLowerCase())
  const fit = matches.filter(
    (m) =>
      (!period || (m.date >= period.from && m.date <= period.to)) &&
      is.every(([key, value]) => groupOf(m, key) === value) &&
      (!team || has(m.home) || has(m.away)),
  )
  const colour = measure === 'yellow cards' ? 'yellow' : 'red'
  const why = new Map<number, number>()
  if (reason)
    for (const c of cards)
      if (c.card === colour && reasonOf(c.label) === reason) why.set(c.matchId, (why.get(c.matchId) ?? 0) + 1)
  const value: Record<Measure, (m: InsightMatch) => number | null> = {
    matches: () => 1,
    'yellow cards': (m) => (reason ? (why.get(m.id) ?? 0) : m.yellows),
    'red cards': (m) => (reason ? (why.get(m.id) ?? 0) : m.reds),
    goals: (m) => m.goals,
    pay: (m) => m.payCents,
    'pay after driving': (m) => (m.payCents === null || m.driveCents === null ? null : m.payCents - m.driveCents),
    'days to be paid': (m) => m.paidAfter,
  }
  const work = (list: InsightMatch[]) => {
    const values = known(list.map(value[measure]))
    return { n: values.length, total: values.reduce((sum, v) => sum + v, 0), average: mean(values) }
  }
  const counted = [
    ...is.map(([, name]) => name),
    ...(reason ? [reason] : []),
    ...(team ? [`teams with "${team}" in the name`] : []),
    ...(period ? [period.name] : []),
  ]
  const { n, total, average } = work(fit)
  if (!n) return { headline: 'No matches to count', counted, rows: null }

  const money = measure === 'pay' || measure === 'pay after driving'
  const days = measure === 'days to be paid'
  const show = (v: number, digits: number) => (money ? formatCents(v) : v.toFixed(digits))
  const over = count(n, 'match', 'matches')
  const each = n > 1 ? `, ${show(average!, 1)} a match` : ''
  const headline =
    measure === 'matches'
      ? over
      : days
        ? `Paid after ${count(Math.round(average!), 'day')} on average, over ${over}`
        : money
          ? `${formatCents(total)} from ${over}${measure === 'pay' ? '' : ' after driving'}${each}`
          : `${count(total, measure.slice(0, -1))} in ${over}${each}`

  const split = new Map<string | null, InsightMatch[]>()
  if (by === 'month') for (const m of fit) split.set(m.date.slice(0, 7), [...(split.get(m.date.slice(0, 7)) ?? []), m])
  const found = by === 'month' ? [...split].sort(([a], [b]) => a!.localeCompare(b!)) : by ? [...groups(fit, by)] : []
  const rows = found.map(([name, list]) => ({ name, ...work(list) })).filter((r) => r.n)
  if (by !== 'month')
    rows.sort(
      (a, b) =>
        Number(a.name === null) - Number(b.name === null) ||
        (measure === 'matches' ? b.n - a.n : b.average! - a.average!),
    )
  return {
    headline,
    counted,
    rows: by
      ? rows.map((r) => ({
          name:
            r.name === null ? 'Not recorded' : by === 'month' ? monthName.format(Date.parse(`${r.name}-01`)) : r.name,
          matches: r.n,
          total: measure === 'matches' || days ? null : show(r.total, 0),
          average: measure === 'matches' ? null : show(r.average!, days ? 0 : 1),
        }))
      : null,
  }
}
