import type { MatchTime, Source, Workout } from '@/domain/telemetry/workout'
import type { Db, Param, Statement } from './types'

/** Raise when files are read differently, so that older ones can be read again. */
const PARSER_VERSION = 1
const DAY = 24 * 60 * 60 * 1000

export type KeptFile = { relPath: string; sha256: string; name: string }
export type NewWorkout = { workout: Workout; matchIds: number[]; /** Matches the app proposed. */ suggested: number[] }
export type NearMatch = MatchTime & { home: string; away: string; date: string; timeZone: string }
export type WorkoutRow = {
  id: number
  source: Source
  name: string | null
  device: string | null
  startedAt: number
  endedAt: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  hasGps: 0 | 1
  matches: { id: number; home: string; away: string }[]
}

const link = (workout: Param, matchId: number, by: 'suggested' | 'manual'): Statement => ({
  sql: `INSERT INTO match_workouts (match_id, workout_id, linked_by, is_primary)
        VALUES (?, ?, ?, NOT EXISTS (SELECT 1 FROM match_workouts WHERE match_id = ? AND is_primary = 1))`,
  params: [matchId, workout, by, matchId],
})
/** After a link has gone, another recording of that match takes its place. */
const PROMOTE: Statement = {
  sql: `UPDATE match_workouts SET is_primary = 1
        WHERE NOT EXISTS (SELECT 1 FROM match_workouts p WHERE p.match_id = match_workouts.match_id AND p.is_primary = 1)
          AND workout_id = (SELECT min(q.workout_id) FROM match_workouts q WHERE q.match_id = match_workouts.match_id)`,
  params: [],
}

/** Everything found in one file, or nothing. */
export async function saveWorkouts(db: Db, file: KeptFile, found: NewWorkout[]): Promise<void> {
  const batch: Statement[] = []
  const add = (sql: string, params: Param[]) => batch.push({ sql, params }) - 1
  found.forEach(({ workout: w, matchIds, suggested }, i) => {
    const id = {
      $ref: add(
        `INSERT INTO workouts (source, name, device, started_at, ended_at, distance_m, avg_hr, max_hr, calories, has_gps, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          w.source,
          w.name,
          w.device,
          w.startedAt,
          w.endedAt,
          w.distanceM,
          w.avgHr,
          w.maxHr,
          w.calories,
          w.hasGps,
          Date.now(),
        ],
      ),
    }
    // A file is kept once, so with several activities in it the first one has it.
    if (!i)
      add(
        'INSERT INTO workout_files (workout_id, format, rel_path, original_name, sha256, parser_version) VALUES (?, ?, ?, ?, ?, ?)',
        [id, w.source, file.relPath, file.name, file.sha256, PARSER_VERSION],
      )
    // One parameter for thousands of points: far faster than a statement each.
    const points = w.points.map((p) => [p.t, p.lat, p.lng, p.altitude, p.speed, p.distance, p.hr, p.cadence])
    const column = (n: number) => `json_extract(value, '$[${n}]')`
    add(
      `INSERT INTO telemetry_points (workout_id, t_ms, lat, lng, altitude_m, speed_mps, distance_m, hr, cadence)
       SELECT ?, ${points[0].map((_, n) => column(n)).join(', ')} FROM json_each(?)`,
      [id, JSON.stringify(points)],
    )
    for (const matchId of matchIds) batch.push(link(id, matchId, suggested.includes(matchId) ? 'suggested' : 'manual'))
  })
  await db.batch(batch).catch((e: Error) => {
    throw e.message.includes('workout_files.sha256') ? new Error('This file has already been imported.') : e
  })
}

export async function listWorkouts(db: Db): Promise<WorkoutRow[]> {
  const rows = await db.select<Omit<WorkoutRow, 'matches'> & { matches: string }>(
    `SELECT w.id, w.source, w.name, w.device, w.started_at AS startedAt, w.ended_at AS endedAt, w.distance_m AS distanceM,
            w.avg_hr AS avgHr, w.max_hr AS maxHr, w.has_gps AS hasGps,
            (SELECT json_group_array(json_object('id', id, 'home', home_team, 'away', away_team)) FROM (
               SELECT m.id, m.home_team, m.away_team FROM match_workouts x JOIN matches m ON m.id = x.match_id
               WHERE x.workout_id = w.id ORDER BY m.match_date, m.kickoff_at, m.id)) AS matches
     FROM workouts w ORDER BY w.started_at DESC, w.id DESC`,
  )
  return rows.map((r) => ({ ...r, matches: JSON.parse(r.matches) }))
}

export const savedTimes = (db: Db) =>
  db.select<{ startedAt: number; endedAt: number }>(
    'SELECT started_at AS startedAt, ended_at AS endedAt FROM workouts ORDER BY started_at',
  )

/** Matches a recording could belong to: those that went ahead, or still may, within half a day or so of it. */
export function matchesNear(db: Db, startedAt: number, endedAt: number): Promise<NearMatch[]> {
  const day = (at: number) => new Date(at).toISOString().slice(0, 10)
  return db.select<NearMatch>(
    `SELECT m.id, m.home_team AS home, m.away_team AS away, m.match_date AS date, m.timezone AS timeZone,
            m.kickoff_at AS kickoffAt, coalesce(m.half_minutes, g.half_minutes, 45) AS halfMinutes
     FROM matches m LEFT JOIN age_groups g ON g.id = m.age_group_id
     WHERE m.status NOT IN ('cancelled', 'postponed') AND m.match_date BETWEEN ? AND ?
       AND (m.kickoff_at IS NULL OR m.kickoff_at BETWEEN ? AND ?)
     ORDER BY m.match_date, m.kickoff_at IS NULL, m.kickoff_at, m.id`,
    [day(startedAt - DAY), day(endedAt + DAY), startedAt - DAY / 2, endedAt + DAY / 2],
  )
}

export async function linkWorkout(db: Db, id: number, matchIds: number[]): Promise<void> {
  const linked = await db.select<{ match_id: number }>('SELECT match_id FROM match_workouts WHERE workout_id = ?', [id])
  const had = linked.map((l) => l.match_id)
  await db.batch([
    ...had
      .filter((m) => !matchIds.includes(m))
      .map((m) => ({ sql: 'DELETE FROM match_workouts WHERE workout_id = ? AND match_id = ?', params: [id, m] })),
    ...matchIds.filter((m) => !had.includes(m)).map((m) => link(id, m, 'manual')),
    PROMOTE,
  ])
}

/** Returns the files that nothing uses any more. */
export async function deleteWorkout(db: Db, id: number): Promise<string[]> {
  const files = await db.select<{ rel_path: string }>('SELECT rel_path FROM workout_files WHERE workout_id = ?', [id])
  await db.batch([{ sql: 'DELETE FROM workouts WHERE id = ?', params: [id] }, PROMOTE])
  return files.map((f) => f.rel_path)
}
