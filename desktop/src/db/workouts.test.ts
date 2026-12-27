import { emptyMatch } from '@/domain/matches/match'
import type { Workout } from '@/domain/telemetry/workout'
import { saveMatch } from './matches'
import { createTestDb } from './testDb'
import { deleteWorkout, linkWorkout, listWorkouts, matchesNear, saveWorkouts, savedTimes } from './workouts'

const START = Date.UTC(2026, 8, 12, 18, 30)
const workout = (over: Partial<Workout> = {}): Workout => ({
  source: 'fit',
  name: 'running',
  device: 'Forerunner 265',
  startedAt: START,
  endedAt: START + 6_600_000,
  distanceM: 9012.5,
  avgHr: 141.5,
  maxHr: 183,
  calories: 640,
  hasGps: true,
  points: [
    { t: 0, lat: 35.5, lng: -81.2, altitude: 250, speed: 3.25, distance: 0, hr: 120, cadence: 80 },
    { t: 1500, lat: null, lng: null, altitude: null, speed: null, distance: 5, hr: null, cadence: null },
  ],
  ...over,
})
const file = (n: number) => ({ relPath: `workouts/file-${n}.fit`, sha256: `sha${n}`, name: 'match.fit' })

async function seeded() {
  const db = createTestDb()
  const add = (home: string, time: string, over = {}) =>
    saveMatch(db, { ...emptyMatch('2026-09-12', 'America/New_York'), myRoleId: '1', home, away: 'Away', time, ...over })
  await add('First', '14:30', { ageGroupId: '5' })
  await add('Second', '16:30', { halfMinutes: '30' })
  await add('Off', '14:30', { status: 'cancelled' })
  await add('Next week', '14:30', { date: '2026-09-19' })
  return db
}

test('a recording is kept with its points, its file and its matches', async () => {
  const db = await seeded()
  await saveWorkouts(db, file(1), [{ workout: workout(), matchIds: [2, 1], suggested: [1] }])
  expect(await listWorkouts(db)).toEqual([
    expect.objectContaining({
      id: 1,
      source: 'fit',
      startedAt: START,
      distanceM: 9012.5,
      avgHr: 141.5,
      hasGps: 1,
      matches: [
        { id: 1, home: 'First', away: 'Away' },
        { id: 2, home: 'Second', away: 'Away' },
      ],
    }),
  ])
  expect(await db.select('SELECT * FROM telemetry_points ORDER BY t_ms')).toEqual([
    {
      workout_id: 1,
      t_ms: 0,
      lat: 35.5,
      lng: -81.2,
      altitude_m: 250,
      speed_mps: 3.25,
      distance_m: 0,
      hr: 120,
      cadence: 80,
    },
    {
      workout_id: 1,
      t_ms: 1500,
      lat: null,
      lng: null,
      altitude_m: null,
      speed_mps: null,
      distance_m: 5,
      hr: null,
      cadence: null,
    },
  ])
  expect(await db.select('SELECT match_id, linked_by, is_primary FROM match_workouts ORDER BY match_id')).toEqual([
    { match_id: 1, linked_by: 'suggested', is_primary: 1 },
    { match_id: 2, linked_by: 'manual', is_primary: 1 },
  ])
  expect(await savedTimes(db)).toEqual([{ startedAt: START, endedAt: START + 6_600_000 }])
})

test('the same file cannot be saved twice', async () => {
  const db = await seeded()
  await saveWorkouts(db, file(1), [{ workout: workout(), matchIds: [], suggested: [] }])
  await expect(
    saveWorkouts(db, { ...file(2), sha256: 'sha1' }, [{ workout: workout(), matchIds: [], suggested: [] }]),
  ).rejects.toThrow('already')
  expect(await listWorkouts(db)).toHaveLength(1)
})

test('a match always has one main recording, also after the first one goes', async () => {
  const db = await seeded()
  await saveWorkouts(db, file(1), [{ workout: workout(), matchIds: [1], suggested: [1] }])
  await saveWorkouts(db, file(2), [{ workout: workout({ source: 'gpx' }), matchIds: [1], suggested: [] }])
  const main = () => db.select('SELECT workout_id FROM match_workouts WHERE is_primary = 1')
  expect(await main()).toEqual([{ workout_id: 1 }])
  expect(await deleteWorkout(db, 1)).toEqual(['workouts/file-1.fit'])
  expect(await main()).toEqual([{ workout_id: 2 }])
  await linkWorkout(db, 2, [2])
  expect(await db.select('SELECT match_id, workout_id, is_primary FROM match_workouts')).toEqual([
    { match_id: 2, workout_id: 2, is_primary: 1 },
  ])
  expect(await db.select('SELECT count(*) AS n FROM telemetry_points')).toEqual([{ n: 2 }])
})

test('the matches to choose from are those around that day that went ahead', async () => {
  const near = await matchesNear(await seeded(), START, START + 6_600_000)
  expect(near).toEqual([
    {
      id: 1,
      home: 'First',
      away: 'Away',
      date: '2026-09-12',
      timeZone: 'America/New_York',
      kickoffAt: START,
      halfMinutes: 40,
    },
    {
      id: 2,
      home: 'Second',
      away: 'Away',
      date: '2026-09-12',
      timeZone: 'America/New_York',
      kickoffAt: START + 7_200_000,
      halfMinutes: 30,
    },
  ])
})
