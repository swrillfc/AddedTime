import { type Checked, sameName } from '@/domain/checked'
import { type MatchFilter, matchWhere, NO_FILTER } from '@/domain/filters'
import {
  type MatchColumns,
  type Lapsed,
  type MatchContext,
  type MatchDraft,
  type MatchValues,
  type ScoreKey,
  validateMatch,
} from '@/domain/matches/match'
import type { MatchStatus } from '@/domain/matches/values'
import { toLocal } from '@/domain/time'
import { listOfficials } from './officials'
import type { Db, Param, Statement } from './types'

export type ReportStatus = 'draft' | 'final' | 'submitted'
export type MatchListItem = {
  id: number
  date: string
  kickoffAt: number | null
  timeZone: string
  home: string
  away: string
  league: string | null
  ageGroup: string | null
  role: string
  roleName: string
  venue: string | null
  field: string | null
  status: MatchStatus
  ftHome: number | null
  ftAway: number | null
  yellows: number
  reds: number
  reportStatus: ReportStatus | null
}

export function listMatches(db: Db, filter: MatchFilter = NO_FILTER): Promise<MatchListItem[]> {
  const where = matchWhere(filter)
  return db.select<MatchListItem>(
    `SELECT m.id, m.match_date AS date, m.kickoff_at AS kickoffAt, m.timezone AS timeZone,
            m.home_team AS home, m.away_team AS away, l.name AS league, g.name AS ageGroup, r.code AS role,
            r.name AS roleName,
            v.name AS venue, f.name AS field, m.status,
            coalesce(m.et_home, m.ft_home) AS ftHome, coalesce(m.et_away, m.ft_away) AS ftAway,
            (SELECT count(*) FROM match_events e WHERE e.match_id = m.id AND e.card = 'yellow') AS yellows,
            (SELECT count(*) FROM match_events e WHERE e.match_id = m.id AND e.card = 'red') AS reds,
            p.status AS reportStatus
     FROM matches m
     JOIN roles r ON r.id = m.my_role_id
     LEFT JOIN leagues l ON l.id = m.league_id
     LEFT JOIN age_groups g ON g.id = m.age_group_id
     LEFT JOIN fields f ON f.id = m.field_id
     LEFT JOIN venues v ON v.id = f.venue_id
     LEFT JOIN match_reports p ON p.match_id = m.id
     WHERE ${where.sql}
     ORDER BY m.match_date DESC, m.kickoff_at IS NULL, m.kickoff_at DESC, m.id DESC`,
    where.params,
  )
}

/** Every year with a match, newest first. */
export async function matchYears(db: Db): Promise<string[]> {
  const rows = await db.select<{ year: string }>(
    'SELECT DISTINCT substr(match_date, 1, 4) AS year FROM matches ORDER BY year DESC',
  )
  return rows.map((r) => r.year)
}

export async function saveMatch(
  db: Db,
  draft: MatchDraft,
  id?: number,
): Promise<Checked<MatchValues> & { id?: number }> {
  const result = validateMatch(draft)
  if (!result.ok) return result
  const { crew, tagIds, ...columns } = result.values
  const batch: Statement[] = []
  const add = (sql: string, params: Param[]) => batch.push({ sql, params }) - 1

  // New people first, so their row ids are known when the crew is written.
  const known = await listOfficials(db)
  const people = crew.map(({ officialId, name, email, emailTyped }): Param => {
    const same = known.filter((o) => sameName(o.name, name))
    const person = same.find((o) => o.id === officialId) ?? same[0]
    if (!person)
      return { $ref: add('INSERT INTO officials (name, email) VALUES (?, ?)', [name, email || null]) }
    if (emailTyped && email !== (person.email ?? ''))
      add('UPDATE officials SET email = ? WHERE id = ?', [email || null, person.id])
    return person.id
  })

  const names = Object.keys(columns) as (keyof MatchColumns)[]
  const values = names.map((n) => columns[n])
  const now = Date.now()
  let match: Param
  if (id === undefined) {
    const marks = [...names, 1, 2].map(() => '?').join(', ')
    const sql = `INSERT INTO matches (${names.join(', ')}, created_at, updated_at) VALUES (${marks})`
    match = { $ref: add(sql, [...values, now, now]) }
  } else {
    match = id
    add(`UPDATE matches SET ${names.map((n) => `${n} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...values, now, id])
    add('DELETE FROM match_crew WHERE match_id = ?', [id])
    add('DELETE FROM match_tags WHERE match_id = ?', [id])
  }
  crew.forEach(({ roleId }, i) => {
    add('INSERT INTO match_crew (match_id, official_id, role_id) VALUES (?, ?, ?)', [match, people[i], roleId])
  })
  for (const tag of tagIds) add('INSERT INTO match_tags (match_id, tag_id) VALUES (?, ?)', [match, tag])

  const results = await db.batch(batch)
  return { ...result, id: typeof match === 'object' && match ? results[match.$ref].lastInsertId : id }
}

const text = (value: string | number | null) => String(value ?? '')

export async function getMatch(db: Db, id: number): Promise<MatchDraft | null> {
  const [m] = await db.select<MatchColumns>('SELECT * FROM matches WHERE id = ?', [id])
  if (!m) return null
  const crew = await db.select<{ officialId: number; name: string; email: string | null; roleId: number }>(
    `SELECT c.official_id AS officialId, o.name, o.email, c.role_id AS roleId
     FROM match_crew c JOIN officials o ON o.id = c.official_id JOIN roles r ON r.id = c.role_id
     WHERE c.match_id = ? ORDER BY r.sort_order, r.id, o.name COLLATE NOCASE`,
    [id],
  )
  const tags = await db.select<{ tag_id: number }>('SELECT tag_id FROM match_tags WHERE match_id = ? ORDER BY tag_id', [id])
  const score = (key: ScoreKey) => ({ home: text(m[`${key}_home`]), away: text(m[`${key}_away`]) })
  return {
    externalRef: text(m.external_ref),
    status: m.status,
    date: m.match_date,
    time: m.kickoff_at === null ? '' : toLocal(m.kickoff_at, m.timezone).time,
    timeZone: m.timezone,
    leagueId: text(m.league_id),
    assignerId: text(m.assigner_id),
    ageGroupId: text(m.age_group_id),
    myRoleId: text(m.my_role_id),
    fieldId: text(m.field_id),
    surface: text(m.surface),
    home: m.home_team,
    away: m.away_team,
    halfMinutes: text(m.half_minutes),
    score: { ht: score('ht'), ft: score('ft'), et: score('et'), pk: score('pk') },
    weather: text(m.weather),
    temperatureF: text(m.temperature_f),
    fieldConditions: text(m.field_conditions),
    stoppageReason: text(m.stoppage_reason),
    stoppedMinute: text(m.stopped_minute),
    notes: text(m.notes),
    tagIds: tags.map((t) => t.tag_id),
    crew: crew.map((c) => ({
      officialId: c.officialId,
      name: c.name,
      email: text(c.email),
      knownEmail: text(c.email),
      roleId: String(c.roleId),
    })),
  }
}

export async function matchContext(db: Db, id: number): Promise<MatchContext> {
  // Own goals count for the other side; kicks from the mark are not goals.
  const goals = (side: 'home' | 'away') => {
    const other = side === 'home' ? 'away' : 'home'
    return `(SELECT count(*) FROM match_events WHERE match_id = m.id AND type = 'goal' AND period IS NOT 'PK'
             AND side = CASE WHEN goal_kind IS 'own_goal' THEN '${other}' ELSE '${side}' END)`
  }
  const [context] = await db.select<Omit<MatchContext, 'lapsed'>>(
    `SELECT (SELECT count(*) FROM matches o WHERE o.id <> m.id AND o.kickoff_at = m.kickoff_at AND o.field_id = m.field_id)
              AS sameSlot, ${goals('home')} AS homeGoals, ${goals('away')} AS awayGoals
     FROM matches m WHERE m.id = ?`,
    [id],
  )
  // Only for a match still to come: nothing can be done about the others.
  const lapsed = await db.select<Lapsed>(
    `WITH needed AS (
       SELECT r.id, r.name, r.expires_on, m.match_date FROM matches m
       JOIN league_registrations lr ON lr.league_id = m.league_id
       JOIN registrations r ON r.id = lr.registration_id AND r.archived = 0
       WHERE m.id = ? AND m.status = 'scheduled'
     )
     SELECT name, expires_on AS expiresOn, NULL AS neededBy FROM needed WHERE expires_on < match_date
     UNION ALL
     SELECT q.name, q.expires_on, group_concat(n.name, ', ' ORDER BY n.name) FROM needed n
     JOIN registration_requirements rr ON rr.registration_id = n.id
     JOIN requirements q ON q.id = rr.requirement_id
     WHERE q.expires_on < n.match_date GROUP BY q.id`,
    [id],
  )
  return { ...context, lapsed }
}

export type MatchContents = { events: number; reports: number; versions: number; fees: number }

/** What would go with the match, and the fees that prevent it. */
export async function matchContents(db: Db, id: number): Promise<MatchContents> {
  const [contents] = await db.select<MatchContents>(
    `SELECT (SELECT count(*) FROM match_events WHERE match_id = m.id) AS events,
            (SELECT count(*) FROM match_reports WHERE match_id = m.id) AS reports,
            (SELECT count(*) FROM report_versions v JOIN match_reports p ON p.id = v.report_id WHERE p.match_id = m.id)
              AS versions,
            (SELECT count(*) FROM fees WHERE match_id = m.id) AS fees
     FROM matches m WHERE m.id = ?`,
    [id],
  )
  return contents
}

export async function deleteMatch(db: Db, id: number): Promise<{ deleted: boolean; fees: number }> {
  const { fees } = await matchContents(db, id)
  if (fees) return { deleted: false, fees }
  await db.batch([{ sql: 'DELETE FROM matches WHERE id = ?', params: [id] }])
  return { deleted: true, fees: 0 }
}

/** The role you last worked in, to start the next match with. */
export async function lastRoleId(db: Db): Promise<string> {
  const [row] = await db.select<{ id: number }>('SELECT my_role_id AS id FROM matches ORDER BY created_at DESC, id DESC LIMIT 1')
  return text(row?.id ?? null)
}
