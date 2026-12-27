import type { MatchListItem } from '@/db/matches'
import type { MatchStatus } from './matches/values'
import { toLocal } from './time'

export type Tally = { name: string; n: number }
export type Summary = {
  total: number
  /** Matches that kicked off with you there. */
  worked: number
  upcoming: MatchListItem[]
  /** Kicked off, but still marked Scheduled. */
  needsResult: MatchListItem[]
  /** Worked, but without a final report. */
  toReport: MatchListItem[]
  byRole: Tally[]
  byLeague: Tally[]
  yellows: number
  reds: number
}

const WORKED: MatchStatus[] = ['completed', 'abandoned', 'suspended']

function tally(names: string[]): Tally[] {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
}

/** Works from the match list itself, so the dashboard and the list always agree. */
export function summarise(matches: MatchListItem[], now: number): Summary {
  const worked = matches.filter((m) => WORKED.includes(m.status))
  const sum = (key: 'yellows' | 'reds') => worked.reduce((total, m) => total + m[key], 0)
  const start = (m: MatchListItem) => m.kickoffAt ?? Date.parse(`${m.date}T00:00:00Z`)
  const soonest = (a: MatchListItem, b: MatchListItem) => a.date.localeCompare(b.date) || start(a) - start(b)
  const ahead = (m: MatchListItem) =>
    m.kickoffAt === null ? m.date >= toLocal(now, m.timeZone).date : m.kickoffAt >= now
  return {
    total: matches.length,
    worked: worked.length,
    upcoming: matches
      .filter((m) => m.status === 'scheduled' && ahead(m))
      .sort(soonest)
      .slice(0, 5),
    needsResult: matches.filter((m) => m.status === 'scheduled' && !ahead(m)).sort(soonest),
    toReport: worked.filter((m) => m.reportStatus === null || m.reportStatus === 'draft').sort(soonest),
    byRole: tally(worked.map((m) => m.roleName)),
    byLeague: tally(worked.map((m) => m.league ?? 'No league')),
    yellows: sum('yellows'),
    reds: sum('reds'),
  }
}
