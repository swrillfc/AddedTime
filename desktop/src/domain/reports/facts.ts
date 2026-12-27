import type { MatchEvent } from '@/domain/matches/events'
import type { ScoreKey } from '@/domain/matches/match'
import type { MatchStatus } from '@/domain/matches/values'
import type { ReportDefinition } from './definition'

/** A looked-up name keeps its id, so renaming it later is not taken for a change. */
export type Named = { id: number; name: string }

/** The referee using this app, among the officials. */
export const ME = 0
export type ReportOfficial = Named & { email: string | null; role: Named }

/** Everything a report says about one match, copied so that an issued report never changes. */
export type MatchFacts = {
  gameNumber: string | null
  status: MatchStatus
  date: string
  kickoffAt: number | null
  timeZone: string
  home: string
  away: string
  league: Named | null
  ageGroup: Named | null
  venue: Named | null
  field: Named | null
  surface: string | null
  /** `own`: entered for this match rather than taken from its age group. */
  halfMinutes: { value: number; own: boolean } | null
  score: Record<ScoreKey, { home: number; away: number } | null>
  weather: string | null
  temperatureF: number | null
  fieldConditions: string | null
  stoppageReason: string | null
  stoppedMinute: number | null
  officials: ReportOfficial[]
  events: MatchEvent[]
}

export type ReportContent = { definition: ReportDefinition; facts: MatchFacts; values: Record<string, string> }
