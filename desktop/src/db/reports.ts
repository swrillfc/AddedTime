import type { MatchColumns, ScoreKey } from '@/domain/matches/match'
import { pickTemplate, type ReportDefinition, readDefinition, STANDARD } from '@/domain/reports/definition'
import { type MatchFacts, ME, type Named, type ReportContent } from '@/domain/reports/facts'
import { listEvents } from './events'
import type { ReportStatus } from './matches'
import { getReferee } from './settings'
import type { Db } from './types'

type FactRow = MatchColumns & {
  league: string | null
  ageGroup: string | null
  usualHalf: number | null
  venue_id: number | null
  venue: string | null
  field: string | null
  role: string
  roleOrder: number
}

export async function getMatchFacts(db: Db, matchId: number): Promise<MatchFacts> {
  const [[m], crew, events, me] = await Promise.all([
    db.select<FactRow>(
      `SELECT m.*, l.name AS league, g.name AS ageGroup, g.half_minutes AS usualHalf, v.id AS venue_id, v.name AS venue,
              f.name AS field, r.name AS role, r.sort_order AS roleOrder
       FROM matches m
       JOIN roles r ON r.id = m.my_role_id
       LEFT JOIN leagues l ON l.id = m.league_id
       LEFT JOIN age_groups g ON g.id = m.age_group_id
       LEFT JOIN fields f ON f.id = m.field_id
       LEFT JOIN venues v ON v.id = f.venue_id
       WHERE m.id = ?`,
      [matchId],
    ),
    db.select<{ id: number; name: string; email: string | null; role_id: number; role: string; roleOrder: number }>(
      `SELECT o.id, o.name, o.email, c.role_id, r.name AS role, r.sort_order AS roleOrder
       FROM match_crew c JOIN officials o ON o.id = c.official_id JOIN roles r ON r.id = c.role_id
       WHERE c.match_id = ? ORDER BY o.name COLLATE NOCASE`,
      [matchId],
    ),
    listEvents(db, matchId),
    getReferee(db),
  ])
  if (!m) throw new Error('This match no longer exists.')

  const named = (id: number | null, name: string | null): Named | null => (id === null ? null : { id, name: name ?? '' })
  const score = (key: ScoreKey) => {
    const [home, away] = [m[`${key}_home`], m[`${key}_away`]]
    return home === null || away === null ? null : { home, away }
  }
  const half = m.half_minutes ?? m.usualHalf
  const you = { id: ME, name: me.name, email: me.email, role_id: m.my_role_id, role: m.role, roleOrder: m.roleOrder }
  return {
    gameNumber: m.external_ref,
    status: m.status,
    date: m.match_date,
    kickoffAt: m.kickoff_at,
    timeZone: m.timezone,
    home: m.home_team,
    away: m.away_team,
    league: named(m.league_id, m.league),
    ageGroup: named(m.age_group_id, m.ageGroup),
    venue: named(m.venue_id, m.venue),
    field: named(m.field_id, m.field),
    surface: m.surface,
    halfMinutes: half === null ? null : { value: half, own: m.half_minutes !== null },
    score: { ht: score('ht'), ft: score('ft'), et: score('et'), pk: score('pk') },
    weather: m.weather,
    temperatureF: m.temperature_f,
    fieldConditions: m.field_conditions,
    stoppageReason: m.stoppage_reason,
    stoppedMinute: m.stopped_minute,
    officials: [you, ...crew]
      .sort((a, b) => a.roleOrder - b.roleOrder)
      .map((o) => ({ id: o.id, name: o.name, email: o.email || null, role: { id: o.role_id, name: o.role } })),
    // Substitutions are for your own log; the report does not list them.
    events: events.filter((e) => e.type !== 'substitution'),
  }
}

type Best = { id: number | null; name: string; definition: string }

async function bestTemplate(db: Db, matchId: number): Promise<Best> {
  const [match] = await db.select<{ leagueId: number | null; ageGroupId: number | null }>(
    'SELECT league_id AS leagueId, age_group_id AS ageGroupId FROM matches WHERE id = ?',
    [matchId],
  )
  const templates = await db.select<Best & { league_id: number | null; age_group_id: number | null }>(
    'SELECT id, name, league_id, age_group_id, definition FROM report_templates WHERE archived = 0 ORDER BY id',
  )
  return pickTemplate(templates, match) ?? { id: null, name: 'Standard', definition: JSON.stringify(STANDARD) }
}

/** Creates the match's report from the best template, unless it has one. */
export async function startReport(db: Db, matchId: number): Promise<number> {
  const template = await bestTemplate(db, matchId)
  await db.batch([
    {
      sql: `INSERT INTO match_reports (match_id, template_id, definition_snapshot, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT (match_id) DO NOTHING`,
      params: [matchId, template.id, template.definition, Date.now()],
    },
  ])
  const [report] = await db.select<{ id: number }>('SELECT id FROM match_reports WHERE match_id = ?', [matchId])
  return report.id
}

/** The template a new report would get, if this one was started from something else. */
export async function betterTemplate(db: Db, { matchId, content }: Report): Promise<{ name: string; definition: ReportDefinition } | null> {
  const best = await bestTemplate(db, matchId)
  const definition = readDefinition(best.definition)
  return JSON.stringify(definition) === JSON.stringify(content.definition) ? null : { name: best.name, definition }
}

/** Starts the report over from the best template. Answers to questions they share are kept. */
export async function applyBestTemplate(db: Db, { id, matchId }: Report): Promise<void> {
  const best = await bestTemplate(db, matchId)
  await db.batch([
    {
      sql: 'UPDATE match_reports SET template_id = ?, definition_snapshot = ?, updated_at = ? WHERE id = ?',
      params: [best.id, best.definition, Date.now(), id],
    },
  ])
}

export type Report = { id: number; matchId: number; status: ReportStatus; content: ReportContent }

type ReportRow = { id: number; match_id: number; status: ReportStatus; definition_snapshot: string; field_values: string }

async function read(db: Db, where: string, id: number): Promise<Report | null> {
  const [row] = await db.select<ReportRow>(`SELECT * FROM match_reports WHERE ${where} = ?`, [id])
  if (!row) return null
  return {
    id: row.id,
    matchId: row.match_id,
    status: row.status,
    content: {
      definition: readDefinition(row.definition_snapshot),
      facts: await getMatchFacts(db, row.match_id),
      values: JSON.parse(row.field_values),
    },
  }
}

export const getReport = (db: Db, matchId: number) => read(db, 'match_id', matchId)

export async function getReportById(db: Db, id: number): Promise<Report> {
  const report = await read(db, 'id', id)
  if (!report) throw new Error('This report no longer exists.')
  return report
}

export async function saveReport(db: Db, reportId: number, values: Record<string, string>): Promise<void> {
  await db.batch([
    {
      sql: 'UPDATE match_reports SET field_values = ?, updated_at = ? WHERE id = ?',
      params: [JSON.stringify(values), Date.now(), reportId],
    },
  ])
}

/** Where the match's report usually goes, as typed: the league's addresses, else the assigner's. */
export async function recipientsFor(db: Db, matchId: number): Promise<string> {
  const [row] = await db.select<{ to: string | null }>(
    `SELECT coalesce(nullif(l.report_email, ''), nullif(a.email, '')) AS "to" FROM matches m
     LEFT JOIN leagues l ON l.id = m.league_id LEFT JOIN assigners a ON a.id = m.assigner_id WHERE m.id = ?`,
    [matchId],
  )
  return row?.to ?? ''
}
