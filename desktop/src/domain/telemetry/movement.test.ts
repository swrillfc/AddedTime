import { byMinute, clean, detectHalves, type Halves, plannedHalves, summarise } from './movement'
import { near } from './pitch'
import type { Point } from './workout'

const HERE = { lat: 35.5, lng: -81.2 }
const point = (t: number, over: Partial<Point> = {}): Point => ({
  t,
  lat: null,
  lng: null,
  altitude: null,
  speed: null,
  distance: null,
  hr: null,
  cadence: null,
  ...over,
})
const east = (s: number, m: number, over = {}) => point(s * 1000, { ...near(HERE, m, 0), ...over })
const MIN = 60_000

test('a jump is dropped, and a lasting move accepted', () => {
  const track = [
    ...Array.from({ length: 20 }, (_, s) => east(s, s * 3)),
    east(20, 900),
    ...Array.from({ length: 10 }, (_, s) => east(21 + s, 63 + s * 3)),
  ]
  expect(clean(track).some((p) => p.lng === track[20].lng)).toBe(false)
  expect(clean(track)).toHaveLength(30)
  // A first position that is far out does not cost the rest of the match.
  expect(clean([east(0, 5000), ...track.slice(1, 20)]).length).toBeGreaterThan(14)
})

test('distance, speed and sprints of part of a recording', () => {
  // 60 s walking at 1.5 m/s, 5 s at 7 m/s, 60 s still
  let m = 0
  const track = Array.from({ length: 126 }, (_, s) => {
    const speed = s <= 60 ? 1.5 : s <= 65 ? 7 : 0
    if (s) m += speed
    return east(s, m, { hr: s < 60 ? 120 : 160 })
  })
  const all = summarise(track, [[0, 125_000]])
  expect(all.metres).toBeCloseTo(125, -1)
  expect(all).toMatchObject({ seconds: 125, sprints: 1, maxHr: 160 })
  expect(all.topSpeed).toBeGreaterThan(6)
  expect(all.topSpeed).toBeLessThan(7.5)
  expect(all.zones.reduce((a, b) => a + b)).toBeCloseTo(125, 0)
  expect(all.zones[0]).toBeGreaterThan(110)
  expect(summarise(track, [[0, 50_000]])).toMatchObject({ sprints: 0, maxHr: 120, avgHr: 120 })
})

test('the watch knows better: its own speed and distance are used when it has them', () => {
  const track = Array.from({ length: 61 }, (_, s) => east(s, s * 3, { speed: 2.5, distance: s * 2.5 }))
  const s = summarise(track, [[0, 60_000]])
  expect(s.metres).toBeCloseTo(150, 5)
  expect(s.topSpeed).toBeCloseTo(2.5, 5)
})

test('a recording without GPS has a heart rate and no distance', () => {
  const s = summarise(
    Array.from({ length: 61 }, (_, i) => point(i * 1000, { hr: 100 + i })),
    [[0, 60_000]],
  )
  expect(s).toMatchObject({ metres: null, topSpeed: null, sprints: null, maxHr: 160 })
})

test('minutes without data are gaps, not zeros', () => {
  const track = [
    ...Array.from({ length: 60 }, (_, s) => point(s * 1000, { hr: 120 })),
    ...Array.from({ length: 60 }, (_, s) => point(180_000 + s * 1000, { hr: 150 })),
  ]
  expect(byMinute(track, 0, 240_000).map((b) => b.hr)).toEqual([120, null, null, 150])
})

test('without a recording to go by, the halves follow kickoff and length', () => {
  expect(plannedHalves(10 * MIN, 45, 130 * MIN)).toEqual([10, 55, 70, 115].map((m) => m * MIN))
  expect(plannedHalves(-5 * MIN, 45, 60 * MIN)).toEqual([0, 40, 55, 60].map((m) => m * MIN))
})

/** A referee who runs in bursts, walks between, and stands about at half time. */
function simulated(seed: number, [k, h1, b, h2]: number[], total: number, busy = 0.6) {
  let state = seed
  const random = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648
  let m = 0
  let speed = 0
  return Array.from({ length: total * 60 }, (_, s) => {
    const minute = s / 60
    const playing = (minute >= k && minute < k + h1) || (minute >= k + h1 + b && minute < k + h1 + b + h2)
    if (s % 8 === 0) speed = random() < (playing ? busy : 0.12) ? 1.2 + random() * 4 : random() * 0.7
    m += speed
    return east(s, m % 60, { speed })
  })
}

test.each([1, 2, 3, 4, 5, 6])('half time is found in a simulated match (%i)', (seed) => {
  const truth = [12 + seed, 46 + (seed % 3), 11 + seed, 47 + (seed % 4)]
  const halves = detectHalves(simulated(seed, truth, 140), { halfMinutes: 45, kickoff: 12 * MIN, breakMinutes: 15 })!
  const [k, h1, b, h2] = truth
  const wanted: Halves = [k * MIN, (k + h1) * MIN, (k + h1 + b) * MIN, (k + h1 + b + h2) * MIN]
  halves.forEach((at, i) => expect(Math.abs(at - wanted[i]) / MIN).toBeLessThan(3))
})

test('one half on its own, or no movement at all, is not guessed at', () => {
  expect(detectHalves(simulated(1, [2, 45, 0, 0], 50), { halfMinutes: 45, kickoff: 0, breakMinutes: 15 })).toBeNull()
  expect(
    detectHalves(
      Array.from({ length: 8000 }, (_, s) => east(s, 0, { speed: 0 })),
      { halfMinutes: 45, kickoff: 0, breakMinutes: 15 },
    ),
  ).toBeNull()
})
