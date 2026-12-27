import type { Stay } from './density'
import type { Calibration } from './pitch'
import { metres, type Point } from './workout'

export const MPH = 0.44704
/** Speeds, from each figure up to the next. */
export const ZONES = [
  { name: 'Standing and walking', from: 0, words: 'under 4.5 mph' },
  { name: 'Jogging', from: 4.5 * MPH, words: '4.5 to 8 mph' },
  { name: 'Running', from: 8 * MPH, words: '8 to 12 mph' },
  { name: 'Sprinting', from: 12 * MPH, words: '12 mph and up' },
]
const SPRINT = ZONES[3].from
/** Nobody with a whistle covers more than this in a second; a GPS error does. */
const FASTEST = 10
/** A watch saving fewer points leaves gaps. A longer one is a pause, not time spent there. */
const LONGEST_GAP = 10_000
const MINUTE = 60_000
/** From and until, in milliseconds since the recording started. */
export type Span = [number, number]
/** First half from and until, second half from and until. */
export type Halves = [number, number, number, number]
export const spans = ([a, b, c, d]: Halves): Span[] => [
  [a, b],
  [c, d],
]

type Fix = Point & { lat: number; lng: number }
const isFix = (p: Point): p is Fix => p.lat !== null && p.lng !== null

/** Without the positions that would need an impossible speed. The stored points stay as they were. */
export function clean(points: Point[]): Fix[] {
  const kept: Fix[] = []
  let refused = 0
  for (const p of points) {
    if (!isFix(p)) continue
    const last = kept.at(-1)
    const possible = !last || metres(last.lat, last.lng, p.lat, p.lng) <= (FASTEST * (p.t - last.t)) / 1000
    // Five in a row are not errors: the earlier position was.
    if (possible || ++refused >= 5) {
      kept.push(p)
      refused = 0
    }
  }
  return kept
}

type Step = { t: number; seconds: number; speed: number }

/** Speed from each point to the next: the watch's own, or over about five seconds, since single positions jitter. */
function steps(points: Point[]): Step[] {
  const own = points.filter((p) => p.speed !== null)
  if (own.length > points.length / 2)
    return own.slice(0, -1).flatMap((p, i) => {
      const gap = own[i + 1].t - p.t
      return gap <= LONGEST_GAP ? [{ t: p.t, seconds: gap / 1000, speed: p.speed! }] : []
    })
  const fixes = clean(points)
  let [from, to] = [0, 0]
  return fixes.slice(0, -1).flatMap((p, i) => {
    const gap = fixes[i + 1].t - p.t
    if (gap > LONGEST_GAP) return []
    while (p.t - fixes[from].t > 2500) from++
    to = Math.max(to, i + 1)
    while (to + 1 < fixes.length && fixes[to + 1].t - p.t <= 2500) to++
    const [a, b] = [fixes[from], fixes[to]]
    const speed = (metres(a.lat, a.lng, b.lat, b.lng) * 1000) / (b.t - a.t)
    return [{ t: p.t, seconds: gap / 1000, speed: Math.min(speed, FASTEST) }]
  })
}

export type Totals = {
  seconds: number
  metres: number | null
  /** Metres a second. */
  topSpeed: number | null
  sprints: number | null
  avgHr: number | null
  maxHr: number | null
  /** Seconds in each of the speed zones. */
  zones: number[]
}

const inside = (within: Span[]) => (p: { t: number }) => within.some(([from, to]) => p.t >= from && p.t < to)

/** A reading at the final whistle still counts. */
const readIn = (within: Span[]) => (p: { t: number }) => within.some(([from, to]) => p.t >= from && p.t <= to)

export function summarise(points: Point[], within: Span[]): Totals {
  const moves = steps(points).filter(inside(within))
  const hr = points.filter(readIn(within)).flatMap((p) => p.hr ?? [])
  const zones = ZONES.map(() => 0)
  let sprints = 0
  let sprint = 0
  let covered = 0
  let top = 0
  for (const [i, { t, seconds, speed }] of moves.entries()) {
    zones[ZONES.findLastIndex((z) => speed >= z.from)] += seconds
    covered += speed * seconds
    if (seconds <= 5) top = Math.max(top, speed)
    const before = moves[i - 1]
    const goesOn = before && t - before.t <= LONGEST_GAP
    const was = goesOn ? sprint : 0
    sprint = speed >= SPRINT ? was + seconds : 0
    if (was < 2 && sprint >= 2) sprints++
  }
  const measured = within.map((span) => points.filter((p) => p.distance !== null && readIn([span])(p)))
  const byWatch = measured.every((m) => m.length > 1)
    ? measured.reduce((sum, m) => sum + m.at(-1)!.distance! - m[0].distance!, 0)
    : 0
  return {
    seconds: within.reduce((sum, [from, to]) => sum + (to - from) / 1000, 0),
    metres: moves.length ? byWatch || covered : null,
    topSpeed: moves.length ? top : null,
    sprints: moves.length ? sprints : null,
    avgHr: hr.length ? hr.reduce((a, b) => a + b, 0) / hr.length : null,
    maxHr: hr.length ? hr.reduce((a, b) => Math.max(a, b)) : null,
    zones,
  }
}

/** Where on the pitch, and for how long. */
export function stays(points: Point[], within: Span[], { toPitch }: Pick<Calibration, 'toPitch'>): Stay[] {
  const isIn = inside(within)
  const fixes = clean(points)
  return fixes.slice(0, -1).flatMap((p, i) => {
    const seconds = Math.min(fixes[i + 1].t - p.t, 5000) / 1000
    return isIn(p) ? [{ ...toPitch(p), seconds }] : []
  })
}

export type Minute = { t: number; speed: number | null; hr: number | null }

export function byMinute(points: Point[], from: number, to: number): Minute[] {
  const bins = Array.from({ length: Math.ceil((to - from) / MINUTE) }, (_, i) => ({
    t: from + i * MINUTE,
    moved: 0,
    seconds: 0,
    beats: 0,
    readings: 0,
  }))
  const bin = (t: number) => bins[Math.floor((t - from) / MINUTE)]
  for (const s of steps(points)) {
    const b = bin(s.t)
    if (b) [b.moved, b.seconds] = [b.moved + s.speed * s.seconds, b.seconds + s.seconds]
  }
  for (const p of points) {
    const b = p.hr === null ? undefined : bin(p.t)
    if (b) [b.beats, b.readings] = [b.beats + p.hr!, b.readings + 1]
  }
  return bins.map((b) => ({
    t: b.t,
    speed: b.seconds >= 10 ? b.moved / b.seconds : null,
    hr: b.readings ? b.beats / b.readings : null,
  }))
}

const BREAK = 15

/** The halves by the clock alone, kept inside the recording. */
export function plannedHalves(kickoff: number, halfMinutes: number, end: number): Halves {
  const at = [0, halfMinutes, halfMinutes + BREAK, 2 * halfMinutes + BREAK]
  return at.map((m) => Math.min(end, Math.max(0, kickoff + m * MINUTE))) as Halves
}

type Plan = { halfMinutes: number; /** Null when it is not known. */ kickoff: number | null; breakMinutes?: number }
const SLOT = 20_000

/**
 * The halves by how you moved: the start, lengths and break that put the most
 * movement inside them and the least outside. Null if that does not stand out.
 */
export function detectHalves(points: Point[], { halfMinutes, kickoff }: Plan): Halves | null {
  const moves = steps(points)
  if (!moves.length) return null
  const slots = Math.ceil((moves.at(-1)!.t + 1) / SLOT)
  const [active, known] = [new Float64Array(slots), new Float64Array(slots)]
  for (const { t, seconds, speed } of moves) {
    const slot = Math.floor(t / SLOT)
    known[slot] += seconds
    if (speed > 1) active[slot] += seconds
  }
  const share = Array.from(active, (a, i) => (known[i] ? a / known[i] : 0))
  // Halfway between a busy and a quiet stretch, so that both a jog and a stroll count for what they are.
  const smooth = share.map((_, i) => {
    const part = share.slice(Math.max(0, i - 6), i + 7)
    return part.reduce((a, b) => a + b, 0) / part.length
  })
  const sorted = [...smooth].sort((a, b) => a - b)
  const [quiet, busy] = [sorted[Math.floor(slots * 0.05)], sorted[Math.floor(slots * 0.8)]]
  if (busy - quiet < 0.15) return null
  const sums = [0]
  for (const s of share) sums.push(sums.at(-1)! + s - (quiet + busy) / 2)
  const score = (from: number, to: number) => sums[to] - sums[from]

  const minutes = (m: number) => Math.round((m * MINUTE) / SLOT)
  const [least, most] = [minutes(halfMinutes - 1), minutes(halfMinutes + 8)]
  const [shortest, longest] = [minutes(5), minutes(25)]
  const around =
    kickoff === null ? [0, slots] : [kickoff - 10 * MINUTE, kickoff + 20 * MINUTE].map((t) => Math.floor(t / SLOT))
  let best = 0
  let found: number[] | null = null
  for (let start = Math.max(0, around[0]); start <= Math.min(slots, around[1]); start++)
    for (let first = start + least; first <= start + most; first++)
      for (let second = first + shortest; second <= first + longest; second++) {
        if (second + least > slots) break
        for (let end = second + least; end <= Math.min(slots, second + most); end++) {
          const total = score(start, first) + score(second, end)
          if (total > best) [best, found] = [total, [start, first, second, end]]
        }
      }
  if (!found) return null
  const rate = (from: number, to: number) => score(from, to) / (to - from)
  // The break has to be the quieter part, or there was none.
  if (rate(found[1], found[2]) >= Math.min(rate(found[0], found[1]), rate(found[2], found[3])) - 0.1) return null
  return found.map((slot) => slot * SLOT) as Halves
}
