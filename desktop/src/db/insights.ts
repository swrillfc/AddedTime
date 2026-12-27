import { type MatchFilter, matchWhere } from '@/domain/filters'
import type { InsightCard, InsightMatch } from '@/domain/insights'
import { SURFACES } from '@/domain/matches/values'
import { toLocal } from '@/domain/time'
import type { Db } from './types'

const WORKED = "m.status IN ('completed', 'abandoned', 'suspended')"

/** The matches you worked that fit the filter, and every card in them. */
export async function insightData(
  db: Db,
  filter: MatchFilter,
): Promise<{ matches: InsightMatch[]; cards: InsightCard[] }> {
  const { sql, params } = matchWhere(filter)
  type Row = Omit<InsightMatch, 'hour'> & { kickoffAt: number | null; timeZone: string }
  const rows = await db.select<Row>(
    `WITH fee AS (
       SELECT match_id, sum(amount_cents) AS pay, max(paid_on) AS paid, min(status = 'paid') AS settled
       FROM fees WHERE status <> 'written_off' AND match_id IS NOT NULL GROUP BY match_id
     ), drive AS (
       SELECT x.match_id, sum(t.miles * t.rate_mills / 10.0 / (SELECT count(*) FROM trip_matches o WHERE o.trip_id = t.id)) AS cents
       FROM trip_matches x JOIN v_trip_deductions t ON t.id = x.trip_id GROUP BY x.match_id
     ), shown AS (
       SELECT match_id, sum(card = 'yellow') AS yellows, sum(card = 'red') AS reds
       FROM match_events WHERE card IS NOT NULL GROUP BY match_id
     )
     SELECT m.id, m.match_date AS date, m.home_team AS home, m.away_team AS away, l.name AS league, g.name AS ageGroup, r.name AS role, a.name AS assigner,
            v.name AS venue, m.surface, m.kickoff_at AS kickoffAt, m.timezone AS timeZone,
            w.rain_in AS rainIn, w.temperature_f AS temperatureF,
            coalesce(m.et_home, m.ft_home) + coalesce(m.et_away, m.ft_away) AS goals,
            coalesce(shown.yellows, 0) AS yellows, coalesce(shown.reds, 0) AS reds,
            fee.pay AS payCents, CAST(round(drive.cents) AS INTEGER) AS driveCents,
            CASE WHEN fee.settled THEN CAST(julianday(fee.paid) - julianday(m.match_date) AS INTEGER) END AS paidAfter
     FROM matches m
     JOIN roles r ON r.id = m.my_role_id
     LEFT JOIN leagues l ON l.id = m.league_id
     LEFT JOIN age_groups g ON g.id = m.age_group_id
     LEFT JOIN assigners a ON a.id = m.assigner_id
     LEFT JOIN fields f ON f.id = m.field_id
     LEFT JOIN venues v ON v.id = f.venue_id
     LEFT JOIN match_weather w ON w.match_id = m.id
     LEFT JOIN fee ON fee.match_id = m.id
     LEFT JOIN drive ON drive.match_id = m.id
     LEFT JOIN shown ON shown.match_id = m.id
     WHERE ${WORKED} AND ${sql} ORDER BY m.match_date, m.id`,
    params,
  )
  const cards = await db.select<InsightCard>(
    `SELECT e.match_id AS matchId, e.card, c.label, e.period, e.minute, coalesce(m.half_minutes, g.half_minutes, 45) AS halfMinutes
     FROM match_events e JOIN matches m ON m.id = e.match_id
     LEFT JOIN age_groups g ON g.id = m.age_group_id
     LEFT JOIN misconduct_codes c ON c.id = e.misconduct_code_id
     WHERE e.card IS NOT NULL AND ${WORKED} AND ${sql} ORDER BY e.id`,
    params,
  )
  return {
    matches: rows.map(({ kickoffAt, timeZone, ...m }) => ({
      ...m,
      surface: m.surface && (SURFACES[m.surface as keyof typeof SURFACES] ?? m.surface),
      hour: kickoffAt === null ? null : Number(toLocal(kickoffAt, timeZone).time.slice(0, 2)),
    })),
    cards,
  }
}

export type TeamAhead = {
  matchId: number
  date: string
  home: string
  away: string
  team: string
  /** Matches of theirs you have worked. */
  seen: number
  last: string
  /** Shown to this team in those matches. */
  yellows: number
  reds: number
}

/** Teams in your next five matches that you have seen before. */
export function teamsAhead(db: Db, now: number, today: string): Promise<TeamAhead[]> {
  return db.select<TeamAhead>(
    `WITH ahead AS (
       SELECT id, match_date, kickoff_at, home_team, away_team FROM matches
       WHERE status = 'scheduled' AND coalesce(kickoff_at >= ?, match_date >= ?)
       ORDER BY match_date, kickoff_at IS NULL, kickoff_at, id LIMIT 5
     ), team AS (
       SELECT *, home_team AS name, 0 AS n FROM ahead UNION ALL SELECT *, away_team, 1 FROM ahead
     ), past AS (
       SELECT m.id, m.match_date, 'home' AS side, m.home_team AS name FROM matches m WHERE ${WORKED}
       UNION ALL SELECT m.id, m.match_date, 'away', m.away_team FROM matches m WHERE ${WORKED}
     )
     SELECT t.id AS matchId, t.match_date AS date, t.home_team AS home, t.away_team AS away, t.name AS team,
            count(DISTINCT p.id) AS seen, max(p.match_date) AS last,
            coalesce(sum(e.card = 'yellow'), 0) AS yellows, coalesce(sum(e.card = 'red'), 0) AS reds
     FROM team t JOIN past p ON trim(p.name) = trim(t.name) COLLATE NOCASE
     LEFT JOIN match_events e ON e.match_id = p.id AND e.side = p.side AND e.card IS NOT NULL
     GROUP BY t.id, t.n ORDER BY t.match_date, t.kickoff_at IS NULL, t.kickoff_at, t.id, t.n`,
    [now, today],
  )
}
