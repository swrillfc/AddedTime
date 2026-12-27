import { type MatchFilter, matchWhere } from '@/domain/filters'
import type { Halves } from '@/domain/telemetry/movement'
import type { Calibration, Corners } from '@/domain/telemetry/pitch'
import type { Point } from '@/domain/telemetry/workout'
import type { Place } from '@/domain/weather'
import type { Db } from './types'

export type FieldPoints = {
  id: number
  venue: string
  field: string
  matches: number
  /** Metres, once it has its corners. */ length: number | null
  width: number | null
}

const NEWEST =
  '(SELECT c.id FROM pitch_calibrations c WHERE c.field_id = f.id ORDER BY c.created_at DESC, c.id DESC LIMIT 1)'
const GOES_AHEAD = "m.status NOT IN ('cancelled', 'postponed')"

export const fieldsInUse = (db: Db) =>
  db.select<FieldPoints>(
    `SELECT f.id, v.name AS venue, f.name AS field, c.length_m AS length, c.width_m AS width,
            (SELECT count(*) FROM matches m WHERE m.field_id = f.id AND ${GOES_AHEAD}) AS matches
     FROM fields f JOIN venues v ON v.id = f.venue_id LEFT JOIN pitch_calibrations c ON c.id = ${NEWEST}
     WHERE v.archived = 0 ORDER BY v.name COLLATE NOCASE, f.id`,
  )

/** Fields a coming match is on, or a recorded one was, that have no corners yet. */
export const fieldsWithoutPoints = (db: Db, today: string) =>
  db.select<{ id: number; venue: string; field: string }>(
    `SELECT f.id, v.name AS venue, f.name AS field FROM fields f JOIN venues v ON v.id = f.venue_id
     WHERE NOT EXISTS (SELECT 1 FROM pitch_calibrations c WHERE c.field_id = f.id)
       AND EXISTS (SELECT 1 FROM matches m WHERE m.field_id = f.id AND ${GOES_AHEAD}
                   AND (m.match_date >= ? OR EXISTS (SELECT 1 FROM match_workouts x WHERE x.match_id = m.id)))
     ORDER BY v.name COLLATE NOCASE, f.id`,
    [today],
  )

const CORNERS = ['a', 'b', 'c', 'd'].flatMap((c) => [`${c}_lat`, `${c}_lng`])

/** Added, not replaced, so earlier measurements remain. The newest one counts. */
export async function saveCorners(
  db: Db,
  fieldId: number,
  { corners, length, width, rms }: Calibration,
): Promise<void> {
  await db.batch([
    {
      sql: `INSERT INTO pitch_calibrations (field_id, method, ${CORNERS.join(', ')}, length_m, width_m, rms_error_m, created_at)
            VALUES (?, 'corners', ${CORNERS.map(() => '?').join(', ')}, ?, ?, ?, ?)`,
      params: [fieldId, ...corners.flatMap((p) => [p.lat, p.lng]), length, width, rms, Date.now()],
    },
  ])
}

type CornerRow = { corners: string | null }
const CORNER_SQL = `(SELECT json_array(${CORNERS.map((c) => `c.${c}`).join(', ')}) FROM pitch_calibrations c WHERE c.id = `
const toCorners = (json: string | null): Corners | null => {
  if (!json) return null
  const n = JSON.parse(json) as number[]
  return [0, 2, 4, 6].map((i) => ({ lat: n[i], lng: n[i + 1] })) as Corners
}

export type FieldDetail = {
  venue: string
  field: string
  place: Place | null
  corners: Corners | null
  /** A match recorded there, to draw its track. */ recordedMatchId: number | null
}

export async function getField(db: Db, id: number): Promise<FieldDetail | null> {
  const [row] = await db.select<
    { venue: string; field: string; lat: number | null; lng: number | null; recordedMatchId: number | null } & CornerRow
  >(
    `SELECT v.name AS venue, f.name AS field, v.lat, v.lng, ${CORNER_SQL}${NEWEST}) AS corners,
            (SELECT m.id FROM matches m JOIN match_workouts x ON x.match_id = m.id JOIN workouts w ON w.id = x.workout_id
             WHERE m.field_id = f.id AND w.has_gps = 1 ORDER BY m.match_date DESC, m.id DESC LIMIT 1) AS recordedMatchId
     FROM fields f JOIN venues v ON v.id = f.venue_id WHERE f.id = ?`,
    [id],
  )
  if (!row) return null
  const { venue, field, lat, lng, recordedMatchId } = row
  return {
    venue,
    field,
    recordedMatchId,
    corners: toCorners(row.corners),
    place: lat === null || lng === null ? null : { lat, lng },
  }
}

export type MatchTrack = {
  startedAt: number
  endedAt: number
  kickoffAt: number | null
  timeZone: string
  halfMinutes: number
  fieldId: number | null
  corners: Corners | null
  /** Milliseconds into the recording. */
  halves: Halves | null
  points: Point[]
}

/** The main recording of a match with all it needs to be read. */
export async function matchTrack(db: Db, matchId: number): Promise<MatchTrack | null> {
  const [row] = await db.select<
    Omit<MatchTrack, 'corners' | 'halves' | 'points'> & CornerRow & { points: string; halves: string }
  >(
    // Points as one text: ten times faster to hand over than a row each.
    `SELECT w.started_at AS startedAt, w.ended_at AS endedAt, m.kickoff_at AS kickoffAt, m.timezone AS timeZone,
            coalesce(m.half_minutes, g.half_minutes, 45) AS halfMinutes, m.field_id AS fieldId,
            ${CORNER_SQL}coalesce(m.calibration_id, ${NEWEST})) AS corners,
            (SELECT json_group_array(json_array(p.t_ms, p.lat, p.lng, p.speed_mps, p.distance_m, p.hr) ORDER BY p.t_ms)
             FROM telemetry_points p WHERE p.workout_id = w.id) AS points,
            (SELECT json_group_object(q.period, json_array(q.started_at, q.ended_at)) FROM match_periods q WHERE q.match_id = m.id) AS halves
     FROM matches m JOIN match_workouts x ON x.match_id = m.id AND x.is_primary = 1 JOIN workouts w ON w.id = x.workout_id
     LEFT JOIN age_groups g ON g.id = m.age_group_id LEFT JOIN fields f ON f.id = m.field_id
     WHERE m.id = ?`,
    [matchId],
  )
  if (!row) return null
  const { corners, halves, points, ...rest } = row
  const periods = JSON.parse(halves) as Partial<Record<'1H' | '2H', [number, number]>>
  const from = (at?: [number, number]) => at?.map((t) => t - row.startedAt)
  const [first, second] = [from(periods['1H']), from(periods['2H'])]
  // A recording of one half only has nothing in the other.
  const saved = first || second ? [...(first ?? [second![0], second![0]]), ...(second ?? [first![1], first![1]])] : null
  return {
    ...rest,
    corners: toCorners(corners),
    halves: saved as Halves | null,
    points: (JSON.parse(points) as (number | null)[][]).map(([t, lat, lng, speed, distance, hr]) => ({
      t: t!,
      lat,
      lng,
      speed,
      distance,
      hr,
      altitude: null,
      cadence: null,
    })),
  }
}

export async function saveHalves(
  db: Db,
  matchId: number,
  startedAt: number,
  halves: Halves,
  source: 'manual' | 'detected',
): Promise<void> {
  const period = (name: string, from: number, to: number) =>
    to > from
      ? {
          sql: `INSERT INTO match_periods (match_id, period, started_at, ended_at, source) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (match_id, period) DO UPDATE
                SET started_at = excluded.started_at, ended_at = excluded.ended_at, source = excluded.source`,
          params: [matchId, name, startedAt + from, startedAt + to, source],
        }
      : { sql: 'DELETE FROM match_periods WHERE match_id = ? AND period = ?', params: [matchId, name] }
  await db.batch([period('1H', halves[0], halves[1]), period('2H', halves[2], halves[3])])
}

export type RecordedMatch = {
  id: number
  date: string
  home: string
  away: string
  /** center, assistant or fourth */
  family: string
  /** Changes with anything its figures come from. */
  version: string
}

export function recordedMatches(db: Db, filter: MatchFilter): Promise<RecordedMatch[]> {
  const where = matchWhere(filter)
  return db.select<RecordedMatch>(
    `SELECT m.id, m.match_date AS date, m.home_team AS home, m.away_team AS away, r.family,
            json_array(w.id, w.imported_at, m.kickoff_at, coalesce(m.half_minutes, g.half_minutes), r.family,
              coalesce(m.calibration_id, ${NEWEST}),
              (SELECT json_group_array(json_array(q.period, q.started_at, q.ended_at)) FROM match_periods q
               WHERE q.match_id = m.id)) AS version
     FROM matches m JOIN roles r ON r.id = m.my_role_id
     JOIN match_workouts x ON x.match_id = m.id AND x.is_primary = 1 JOIN workouts w ON w.id = x.workout_id
     LEFT JOIN age_groups g ON g.id = m.age_group_id LEFT JOIN fields f ON f.id = m.field_id
     WHERE ${where.sql}
     ORDER BY m.match_date, m.kickoff_at, m.id`,
    where.params,
  )
}
