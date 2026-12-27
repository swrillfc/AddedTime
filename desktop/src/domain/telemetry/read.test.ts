import { fit, gpx, run, START, tcx } from '@/test/workoutFiles'
import { readWorkouts } from './read'

const bytes = (text: string) => new TextEncoder().encode(text)
const read = (name: string, data: string | Uint8Array<ArrayBuffer>) =>
  readWorkouts(name, typeof data === 'string' ? bytes(data) : data)

test('a GPX file: position, height, heart rate and a distance worked out from the track', async () => {
  const [w] = await read('match.gpx', gpx(run(120)))
  expect(w).toMatchObject({
    source: 'gpx',
    name: 'Afternoon Match',
    device: 'Garmin Connect',
    startedAt: START,
    endedAt: START + 120_000,
    hasGps: true,
    maxHr: 159,
    calories: null,
  })
  expect(w.points).toHaveLength(121)
  expect(w.points[1]).toEqual({
    t: 1000,
    lat: 35.50003,
    lng: -81.2,
    altitude: 250.5,
    speed: null,
    distance: null,
    hr: 121,
    cadence: 80,
  })
  expect(w.distanceM).toBeCloseTo(120 * 3.336, 0)
})

test('a TCX file: laps add up, and the watch has its name', async () => {
  const [w] = await read('match.TCX', tcx(run(90)))
  expect(w).toMatchObject({
    source: 'tcx',
    name: 'Running',
    device: 'Forerunner 265',
    distanceM: 9500,
    calories: 420,
    maxHr: 181,
  })
  expect(w.points[2]).toMatchObject({ t: 2000, speed: 3.3, distance: 6.6, hr: 122 })
})

test('a FIT file: the totals are those of the watch', async () => {
  const [w] = await read('match.fit', fit(run(90)))
  expect(w).toMatchObject({
    source: 'fit',
    startedAt: START,
    endedAt: START + 90_000,
    distanceM: 9500,
    calories: 640,
    avgHr: 141,
    maxHr: 183,
    hasGps: true,
  })
  expect(w.points).toHaveLength(91)
  expect(w.points[2]).toMatchObject({ t: 2000, speed: 3.3, distance: 6.6, hr: 122 })
  expect(w.points[2].lat).toBeCloseTo(35.50006, 5)
  expect(w.device).toMatch(/Forerunner|Garmin/i)
})

test('bad points are left out, repeated and unordered times sorted', async () => {
  const points = run(10)
  points[3] = { ...points[3], lat: 0, lng: 0 }
  points[4] = { ...points[4], lat: 200 }
  points[5] = { ...points[5], hr: 900 }
  const [w] = await read('x.gpx', gpx([...points.slice(6), ...points.slice(0, 6), points[2]]))
  expect(w.points.map((p) => p.t)).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10_000])
  expect([w.points[3].lat, w.points[4].lat, w.points[5].hr]).toEqual([null, null, null])
})

test('two activities in one file are two recordings', async () => {
  const one = gpx(run(60))
  const second = gpx(run(60), { start: START + 7_200_000, name: 'Second' }).match(/<trk>[\s\S]*<\/trk>/)![0]
  expect((await read('x.gpx', one.replace('</gpx>', `${second}</gpx>`))).map((w) => w.name)).toEqual([
    'Afternoon Match',
    'Second',
  ])
})

test.each([
  ['notes.txt', 'hello', /FIT, GPX or TCX/],
  ['activity.zip', 'PK', /Open the ZIP/],
  ['x.gpx', 'not xml <', /could not be read/],
  ['x.fit', 'not a fit file at all', /could not be read/],
  ['route.gpx', '<gpx><rte><rtept lat="1" lon="2"/></rte></gpx>', /no recording/],
  [
    'route.gpx',
    '<gpx><trk><trkseg><trkpt lat="1" lon="2"/><trkpt lat="1" lon="2.1"/></trkseg></trk></gpx>',
    /no times/,
  ],
])('%s says what is wrong', async (name, text, message) => {
  await expect(read(name, text)).rejects.toThrow(message)
})

test('six hours at a point a second are read quickly', async () => {
  const file = fit(run(21_600))
  const start = performance.now()
  expect((await read('day.fit', file))[0].points).toHaveLength(21_601)
  expect(performance.now() - start).toBeLessThan(5000)
})
