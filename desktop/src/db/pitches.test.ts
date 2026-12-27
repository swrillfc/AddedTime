import { emptyMatch } from '@/domain/matches/match'
import { calibrate, rectangle } from '@/domain/telemetry/pitch'
import { saveMatch } from './matches'
import { fieldsInUse, fieldsWithoutPoints, matchTrack, recordedMatches, saveCorners, saveHalves } from './pitches'
import { createTestDb } from './testDb'
import { saveVenue } from './venues'
import { saveWorkouts } from './workouts'
import { NO_FILTER } from '@/domain/filters'

const START = Date.UTC(2026, 8, 12, 18, 20)
const CENTRE = { lat: 35.5, lng: -81.2 }
async function seeded() {
  const db = createTestDb()
  await saveVenue(db, {
    name: 'Park',
    address: '',
    location: '35.5, -81.2',
    roundTripMiles: '',
    notes: '',
    fields: ['1', '2', '3'].map((name) => ({ name, surface: 'grass' as const })),
  })
  const add = (home: string, date: string, fieldId: string, over = {}) =>
    saveMatch(db, {
      ...emptyMatch(date, 'America/New_York'),
      myRoleId: '1',
      home,
      away: 'Away',
      time: '14:30',
      fieldId,
      ...over,
    })
  await add('Recorded', '2026-09-12', '1')
  await add('Coming', '2027-03-01', '2')
  await add('Old', '2026-09-01', '3')
  await add('Called off', '2027-03-02', '3', { status: 'cancelled' })
  const point = (t: number) => ({
    t,
    lat: 35.5,
    lng: -81.2,
    altitude: null,
    speed: 1,
    distance: t / 1000,
    hr: 120,
    cadence: null,
  })
  await saveWorkouts(db, { relPath: 'workouts/a.fit', sha256: 'a', name: 'a.fit' }, [
    {
      workout: {
        source: 'fit',
        name: null,
        device: null,
        startedAt: START,
        endedAt: START + 7_200_000,
        distanceM: 1,
        avgHr: 1,
        maxHr: 1,
        calories: null,
        hasGps: true,
        points: [0, 1000, 2000].map(point),
      },
      matchIds: [1],
      suggested: [],
    },
  ])
  return db
}
const corners = (length = 105) => {
  const result = calibrate(rectangle(CENTRE, length))
  if (!result.ok) throw new Error()
  return result.values
}

test('fields of coming and recorded matches ask for GPS points, until they have them', async () => {
  const db = await seeded()
  const names = async () => (await fieldsWithoutPoints(db, '2026-12-27')).map((f) => `${f.venue} ${f.field}`)
  expect(await names()).toEqual(['Park 1', 'Park 2'])
  await saveCorners(db, 1, corners())
  expect(await names()).toEqual(['Park 2'])
  expect(await fieldsInUse(db)).toEqual([
    { id: 1, venue: 'Park', field: '1', matches: 1, length: expect.closeTo(105, 3), width: expect.closeTo(68, 3) },
    { id: 2, venue: 'Park', field: '2', matches: 1, length: null, width: null },
    { id: 3, venue: 'Park', field: '3', matches: 1, length: null, width: null },
  ])
})

test('a match has its recording, the newest corners of its field, and its halves', async () => {
  const db = await seeded()
  expect(await matchTrack(db, 2)).toBeNull()
  expect(await matchTrack(db, 1)).toMatchObject({
    startedAt: START,
    kickoffAt: START + 600_000,
    halfMinutes: 45,
    corners: null,
    halves: null,
    fieldId: 1,
    points: [{ t: 0, speed: 1, hr: 120 }, { t: 1000 }, { t: 2000 }],
  })
  await saveCorners(db, 1, corners(90))
  await saveCorners(db, 1, corners(105))
  await saveHalves(db, 1, START, [600_000, 3_300_000, 4_200_000, 6_900_000], 'manual')
  await saveHalves(db, 1, START, [660_000, 3_300_000, 4_200_000, 6_900_000], 'detected')
  const track = (await matchTrack(db, 1))!
  expect(track.halves).toEqual([660_000, 3_300_000, 4_200_000, 6_900_000])
  const fitted = calibrate(track.corners!)
  expect(fitted.ok && fitted.values.length).toBeCloseTo(105, 3)
})

test('a recording of one half only has the other one empty', async () => {
  const db = await seeded()
  await saveHalves(db, 1, START, [0, 100, 200, 300], 'manual')
  await saveHalves(db, 1, START, [0, 100, 100, 100], 'manual')
  expect((await matchTrack(db, 1))!.halves).toEqual([0, 100, 100, 100])
})

test('recorded matches follow the filter', async () => {
  const db = await seeded()
  expect(await recordedMatches(db, NO_FILTER)).toEqual([
    { id: 1, date: '2026-09-12', home: 'Recorded', away: 'Away', family: 'center', version: expect.any(String) },
  ])
  expect(await recordedMatches(db, { ...NO_FILTER, from: '2027-01-01' })).toEqual([])
})

test('new corners, halves or kickoff make a match one to read again', async () => {
  const db = await seeded()
  const versions = new Set<string>()
  const note = async () => versions.add((await recordedMatches(db, NO_FILTER))[0].version)
  await note()
  await note()
  expect(versions.size).toBe(1)
  await saveCorners(db, 1, corners())
  await note()
  await saveHalves(db, 1, START, [0, 100, 200, 300], 'manual')
  await note()
  await db.batch([{ sql: 'UPDATE matches SET kickoff_at = kickoff_at + 60000 WHERE id = 1', params: [] }])
  await note()
  expect(versions.size).toBe(4)
})
