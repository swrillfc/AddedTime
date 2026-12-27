import { count } from '@/lib/format'
import type { Tally } from './dashboard'

/** One match you worked. Null means it was not recorded. */
export type InsightMatch = {
  id: number
  date: string
  home: string
  away: string
  league: string | null
  ageGroup: string | null
  role: string | null
  assigner: string | null
  venue: string | null
  surface: string | null
  /** Of kickoff, where it was played. */
  hour: number | null
  rainIn: number | null
  temperatureF: number | null
  goals: number | null
  yellows: number
  reds: number
  payCents: number | null
  /** Its share of the drive there, at the IRS rate. */
  driveCents: number | null
  /** Days from the match until its last fee was paid. */
  paidAfter: number | null
}
export type InsightCard = {
  matchId: number
  card: 'yellow' | 'red'
  label: string | null
  period: string | null
  minute: number | null
  halfMinutes: number
}

const inOrder = (counts: Map<string, number>): Tally[] =>
  [...counts].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))

// When and why cards were shown

export const PARTS = [
  'First half, first third',
  'First half, middle third',
  'First half, last third',
  'Second half, first third',
  'Second half, middle third',
  'Second half, last third',
]

/** Which sixth of the match. Time added on belongs to the last third of its half. */
export function partOfMatch({ period, minute, halfMinutes }: InsightCard): number | null {
  if (minute === null || (period !== null && period !== '1H' && period !== '2H')) return null
  const second = period === null ? minute > halfMinutes : period === '2H'
  const into = Math.max(minute - (second ? halfMinutes : 0), 1)
  return (second ? 3 : 0) + Math.min(2, Math.floor((into - 1) / (halfMinutes / 3)))
}

export function cardTiming(cards: InsightCard[]): number[] {
  const parts = PARTS.map(() => 0)
  for (const card of cards) {
    const part = partOfMatch(card)
    if (part !== null) parts[part]++
  }
  return parts
}

/** Without the notes some labels carry about older code sheets. */
export const reasonOf = (label: string | null) => label?.replace(/\s*\(.*\)$/, '') ?? 'No reason given'

export function reasons(cards: InsightCard[]): Tally[] {
  const counts = new Map<string, number>()
  for (const { label } of cards) {
    const name = reasonOf(label)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return inOrder(counts)
}

// Groups of matches

export const GROUPINGS = {
  league: 'League',
  ageGroup: 'Age group',
  role: 'Role',
  assigner: 'Assigner',
  venue: 'Venue',
  surface: 'Surface',
  conditions: 'Conditions',
  start: 'Kickoff time',
} as const
export type Grouping = keyof typeof GROUPINGS

export function groupOf(m: InsightMatch, by: Grouping): string | null {
  if (by === 'start') {
    if (m.hour === null) return null
    return m.hour < 12 ? 'Morning' : m.hour < 17 ? 'Afternoon' : 'Evening'
  }
  if (by === 'conditions') {
    if (m.rainIn === null || m.temperatureF === null) return null
    if (m.rainIn >= 0.02) return 'Rain'
    if (m.temperatureF >= 85) return 'Hot (85°F or above)'
    return m.temperatureF <= 45 ? 'Cold (45°F or below)' : 'Mild'
  }
  return m[by]
}

export function groups(matches: InsightMatch[], by: Grouping): Map<string | null, InsightMatch[]> {
  const found = new Map<string | null, InsightMatch[]>()
  for (const m of matches) {
    const name = groupOf(m, by)
    const group = found.get(name)
    if (group) group.push(m)
    else found.set(name, [m])
  }
  return found
}

export const known = (values: (number | null)[]) => values.filter((v) => v !== null)
export const mean = (values: number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null)

export type GroupRow = {
  /** Null for matches where it was not recorded. */
  name: string | null
  matches: number
  /** Averages for one match. */
  yellows: number
  reds: number
  goals: number | null
  payCents: number | null
  /** For the matches with both a fee and a drive. */
  afterDriveCents: number | null
  paidAfter: number | null
}

export function compare(matches: InsightMatch[], by: Grouping): GroupRow[] {
  return [...groups(matches, by)]
    .map(([name, list]) => ({
      name,
      matches: list.length,
      yellows: mean(list.map((m) => m.yellows))!,
      reds: mean(list.map((m) => m.reds))!,
      goals: mean(known(list.map((m) => m.goals))),
      payCents: mean(known(list.map((m) => m.payCents))),
      afterDriveCents: mean(
        known(list.map((m) => (m.payCents === null || m.driveCents === null ? null : m.payCents - m.driveCents))),
      ),
      paidAfter: mean(known(list.map((m) => m.paidAfter))),
    }))
    .sort(
      (a, b) =>
        Number(a.name === null) - Number(b.name === null) ||
        b.matches - a.matches ||
        a.name!.localeCompare(b.name!, 'en', { numeric: true }),
    )
}

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** The twelve months up to the latest match, or since the first if that is sooner. */
export function monthly(matches: InsightMatch[]): Tally[] {
  if (!matches.length) return []
  const index = ({ date }: InsightMatch) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
  const all = matches.map(index)
  const last = all.reduce((a, b) => Math.max(a, b))
  const first = Math.max(
    last - 11,
    all.reduce((a, b) => Math.min(a, b)),
  )
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    name: monthName.format(Date.UTC(Math.floor((first + i) / 12), (first + i) % 12)),
    n: all.filter((month) => month === first + i).length,
  }))
}

// What stands out

export type StandOut = { text: string; basis: string }

const FEWEST = 10
/**
 * How many standard errors apart. The usual 2 is for one comparison, and this
 * makes dozens: on made-up seasons with no real differences, 3 still reported
 * one in up to 40% of them, and 4 in at most 7%.
 */
const APART = 4

/** Never less spread than counts of that size have by chance, so a run of equal values is not certainty. */
const spread = (values: number[], average: number, overall: number) =>
  Math.max(values.reduce((sum, v) => sum + (v - average) ** 2, 0) / (values.length - 1), overall) / values.length

const SUBJECT: Record<Grouping, (name: string) => string | null> = {
  league: (n) => `Matches in ${n}`,
  ageGroup: (n) => `${n} matches`,
  role: (n) => `Matches as ${n}`,
  assigner: (n) => `Matches from ${n}`,
  venue: (n) => `Matches at ${n}`,
  surface: (n) => `Matches on ${n.toLowerCase()}`,
  conditions: (n) =>
    n === 'Mild'
      ? null
      : n === 'Rain'
        ? 'Matches in the rain'
        : `Matches at ${n.startsWith('Hot') ? '85°F or above' : '45°F or below'}`,
  start: (n) => `${n} matches`,
}
const MEASURES: { of: (m: InsightMatch) => number | null; say: (here: number, others: number) => string }[] = [
  {
    of: (m) => m.yellows,
    say: (a, b) => `average ${a.toFixed(1)} yellow cards, against ${b.toFixed(1)} in your others.`,
  },
  { of: (m) => m.goals, say: (a, b) => `average ${a.toFixed(1)} goals, against ${b.toFixed(1)} in your others.` },
  {
    of: (m) => m.paidAfter,
    say: (a, b) =>
      `are paid ${count(Math.round(a), 'day')} later on average, against ${Math.round(b)} for your others.`,
  },
]

function differences(matches: InsightMatch[]): StandOut[] {
  const found: (StandOut & { apart: number; same: string })[] = []
  for (const by of Object.keys(GROUPINGS) as Grouping[]) {
    const named = [...groups(matches, by)].filter(([name]) => name !== null)
    MEASURES.forEach(({ of, say }, measure) => {
      const pool = named.map(([name, list]) => ({ name: name!, list, values: known(list.map(of)) }))
      let best: (typeof found)[number] | undefined
      for (const { name, list, values } of pool) {
        const subject = SUBJECT[by](name)
        const others = pool.filter((p) => p.name !== name).flatMap((p) => p.values)
        if (!subject || values.length < FEWEST || others.length < FEWEST) continue
        const [a, b, overall] = [mean(values)!, mean(others)!, mean([...values, ...others])!]
        const apart = Math.abs(a - b) / Math.sqrt(spread(values, a, overall) + spread(others, b, overall))
        if (!(apart >= APART) || Math.abs(a - b) < 0.2 * Math.max(a, b) || (best && best.apart >= apart)) continue
        best = {
          apart,
          same: `${measure} ${list.map((m) => m.id).join()}`,
          text: `${subject} ${say(a, b)}`,
          basis: `${count(values.length, 'match', 'matches')} against ${others.length.toLocaleString('en-US')}`,
        }
      }
      // One venue may hold a whole league: those are the same matches, so the same news.
      if (best && !found.some((f) => f.same === best.same)) found.push(best)
    })
  }
  return found
    .sort((a, b) => b.apart - a.apart)
    .slice(0, 5)
    .map(({ text, basis }) => ({ text, basis }))
}

function bunched(cards: InsightCard[]): StandOut[] {
  const parts = cardTiming(cards)
  const total = parts.reduce((sum, n) => sum + n, 0)
  const most = Math.max(...parts)
  const even = total / parts.length
  if (total < 30 || (most - even) / Math.sqrt(even * (1 - 1 / parts.length)) < APART) return []
  const part = PARTS[parts.indexOf(most)]
  return [
    {
      text: `${Math.round((most / total) * 100)}% of your cards come in the ${part.toLowerCase()}. An even spread would be 17%.`,
      basis: `${count(total, 'card')} with a minute`,
    },
  ]
}

function thisYear(matches: InsightMatch[], today: string): StandOut[] {
  const year = Number(today.slice(0, 4))
  const upTo = (y: number) =>
    matches.filter((m) => m.date.startsWith(`${y}-`) && m.date.slice(5) <= today.slice(5)).length
  const [now, before] = [upTo(year), upTo(year - 1)]
  if (!now || before < 5) return []
  const change = now === before ? 'the same as' : `${Math.abs(now - before)} ${now > before ? 'more' : 'fewer'} than`
  return [
    {
      text: `You have worked ${count(now, 'match', 'matches')} in ${year}, ${change} by this date in ${year - 1}.`,
      basis: `${now.toLocaleString('en-US')} against ${before.toLocaleString('en-US')}`,
    },
  ]
}

/** `byDate` is false when dates are chosen, since a cut-off year compares with nothing. */
export const standOut = (
  matches: InsightMatch[],
  cards: InsightCard[],
  { today, byDate }: { today: string; byDate: boolean },
): StandOut[] => [...(byDate ? thisYear(matches, today) : []), ...differences(matches), ...bunched(cards)]
