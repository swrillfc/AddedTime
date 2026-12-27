import { calibrate, type Corners, near, rectangle, toCorners } from './pitch'
import { density, ninths, STANDARD } from './density'
import { metres } from './workout'

const CENTRE = { lat: 35.5, lng: -81.2 }
const pitch = (length = 105, width = 68, bearing = 30) => rectangle(CENTRE, length, width, bearing)

test('a pitch is measured, and a place on it found, whichever corner comes first', () => {
  const [a, b, c, d] = pitch()
  for (const corners of [
    [a, b, c, d],
    [c, a, d, b],
    [d, c, b, a],
    [b, d, a, c],
  ] as Corners[]) {
    const result = calibrate(corners)
    if (!result.ok) throw new Error('refused')
    const { length, width, rms, toPitch } = result.values
    expect([length, width, rms].map((n) => Math.round(n * 100) / 100)).toEqual([105, 68, 0])
    const middle = toPitch(CENTRE)
    expect([middle.x, middle.y].map((n) => Math.round(n * 10) / 10)).toEqual([52.5, 34])
  }
})

test('the picture is never a mirror image, and its right-hand end is the eastern one', () => {
  for (const bearing of [0, 45, 90, 135, 200, 300]) {
    const result = calibrate(pitch(105, 68, bearing))
    if (!result.ok) throw new Error('refused')
    const at = result.values.toPitch
    const east = at({ lat: CENTRE.lat, lng: CENTRE.lng + 0.0001 })
    const north = at({ lat: CENTRE.lat + 0.0001, lng: CENTRE.lng })
    expect(east.x).toBeGreaterThanOrEqual(52.49)
    expect((east.x - 52.5) * (north.y - 34) - (east.y - 34) * (north.x - 52.5)).toBeGreaterThan(0)
  }
})

test('corners a couple of metres off are accepted, a wrong one is not', () => {
  const corners = pitch()
  corners[0] = near(corners[0], 2, -1.5)
  const slightly = calibrate(corners)
  expect(slightly.ok && slightly.values.rms).toBeGreaterThan(0.3)
  corners[0] = near(corners[0], 40, 0)
  expect(calibrate(corners)).toMatchObject({ ok: false, errors: { corners: expect.stringContaining('rectangle') } })
  expect(calibrate(pitch(200, 100))).toMatchObject({
    ok: false,
    errors: { corners: expect.stringContaining('219 by 109 yards') },
  })
  expect(calibrate([CENTRE, CENTRE, CENTRE, CENTRE]).ok).toBe(false)
})

test('typed corners say which one is wrong', () => {
  expect(toCorners(['35.1, -81', 'x', '', '35.2, -81.1'])).toEqual({
    ok: false,
    errors: { 1: expect.any(String), 2: 'Required' },
  })
})

test('moving a place by metres moves it that far', () => {
  const moved = near(CENTRE, 30, 40)
  expect(metres(CENTRE.lat, CENTRE.lng, moved.lat, moved.lng)).toBeCloseTo(50, 1)
})

test('the heatmap holds all the time spent, where it was spent', () => {
  const still = { x: 52.5, y: 34 }
  const spots = [
    { ...still, seconds: 60 },
    { x: 10, y: 60, seconds: 20 },
    { x: 300, y: 0, seconds: 99 },
  ]
  const grid = density(spots, 105, 68)
  expect(grid.cells.reduce((a, b) => a + b, 0)).toBeCloseTo(80, 3)
  const top = grid.cells.indexOf(Math.max(...grid.cells))
  expect([(top % grid.columns) - STANDARD.margin, Math.floor(top / grid.columns) - STANDARD.margin]).toEqual([52, 33])
  // Rows as drawn: the far touchline first.
  expect(ninths(spots, 105, 68)).toEqual([
    [0.25, 0, 0],
    [0, 0.75, 0],
    [0, 0, 0],
  ])
})

test('pitches of different sizes share one picture', () => {
  const small = density([{ x: 90, y: 55, seconds: 1 }], 90, 55)
  const top = small.cells.indexOf(Math.max(...small.cells))
  expect(top % small.columns).toBeGreaterThanOrEqual(104 + STANDARD.margin)
})
