export type Source = 'fit' | 'gpx' | 'tcx'
export type Point = {
  /** Milliseconds since the recording started. */
  t: number
  lat: number | null
  lng: number | null
  /** Metres, and metres per second, as recorded. */
  altitude: number | null
  speed: number | null
  distance: number | null
  hr: number | null
  cadence: number | null
}
export type Workout = {
  source: Source
  name: string | null
  device: string | null
  startedAt: number
  endedAt: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  calories: number | null
  hasGps: boolean
  points: Point[]
}
/** As a file has it: the time is an instant, and anything may be missing or wrong. */
export type RawPoint = { at: number } & { [K in Exclude<keyof Point, 't'>]?: number | null }
type Totals = Partial<Pick<Workout, 'name' | 'device' | 'distanceM' | 'avgHr' | 'maxHr' | 'calories'>> & {
  startedAt?: number | null
  endedAt?: number | null
}

const EARTH = 6_371_008.8
const rad = Math.PI / 180

/** Metres between two places. */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const x = Math.sin(((bLat - aLat) * rad) / 2)
  const y = Math.sin(((bLng - aLng) * rad) / 2)
  return 2 * EARTH * Math.asin(Math.sqrt(x * x + Math.cos(aLat * rad) * Math.cos(bLat * rad) * y * y))
}

const within = (v: number | null | undefined, least: number, most: number) =>
  typeof v === 'number' && v >= least && v <= most ? v : null
const whole = (v: number | null) => (v === null ? null : Math.round(v))

/** The same shape whatever the file: in order, one point per moment, impossible values left out. */
export function toWorkout(source: Source, raw: RawPoint[], totals: Totals): Workout {
  const timed = raw.filter((p) => Number.isFinite(p.at)).sort((a, b) => a.at - b.at)
  if (!raw.length) throw new Error('There is no recording in this file.')
  if (timed.length < 2) throw new Error('This file has no times in it, so it is a route rather than a recording.')
  const startedAt = Math.min(totals.startedAt || timed[0].at, timed[0].at)
  const points = new Map<number, Point>()
  for (const p of timed) {
    const lat = within(p.lat, -90, 90)
    const lng = within(p.lng, -180, 180)
    // 0, 0 is what some watches write before they have found a position.
    const placed = lat !== null && lng !== null && (lat !== 0 || lng !== 0)
    points.set(p.at - startedAt, {
      t: p.at - startedAt,
      lat: placed ? lat : null,
      lng: placed ? lng : null,
      altitude: within(p.altitude, -500, 9000),
      speed: within(p.speed, 0, 100),
      distance: within(p.distance, 0, 1e6),
      hr: whole(within(p.hr, 25, 250)),
      cadence: whole(within(p.cadence, 0, 300)),
    })
  }
  const list = [...points.values()]
  const hr = list.flatMap((p) => p.hr ?? [])
  const fixes = list.filter((p) => p.lat !== null)
  const track = fixes.reduce(
    (sum, p, i) => (i ? sum + metres(fixes[i - 1].lat!, fixes[i - 1].lng!, p.lat!, p.lng!) : 0),
    0,
  )
  return {
    source,
    name: totals.name || null,
    device: totals.device || null,
    startedAt,
    endedAt: Math.max(totals.endedAt || 0, startedAt + list.at(-1)!.t),
    distanceM: totals.distanceM || (fixes.length > 1 ? track : null),
    avgHr: within(totals.avgHr, 25, 250) ?? (hr.length ? hr.reduce((a, b) => a + b, 0) / hr.length : null),
    maxHr: within(totals.maxHr, 25, 250) ?? (hr.length ? hr.reduce((a, b) => Math.max(a, b)) : null),
    calories: totals.calories || null,
    hasGps: fixes.length > 1,
    points: list,
  }
}

// Which match a recording belongs to

type Span = { startedAt: number; endedAt: number }
export type MatchTime = { id: number; kickoffAt: number | null; halfMinutes: number }
const MINUTE = 60_000

/** Matches it ran through for at least 20 minutes, or half of a shorter match. */
export function matchesDuring({ startedAt, endedAt }: Span, matches: MatchTime[]): number[] {
  return matches
    .filter(({ kickoffAt, halfMinutes }) => {
      if (kickoffAt === null) return false
      const length = (2 * halfMinutes + 15) * MINUTE
      const shared = Math.min(endedAt, kickoffAt + length) - Math.max(startedAt, kickoffAt)
      return shared >= Math.min(20 * MINUTE, length / 2)
    })
    .map((m) => m.id)
}

/** The same activity exported twice, or in two formats, differs by seconds at most. */
export const alreadyThere = (w: Span, saved: Span[]) =>
  saved.some((s) => Math.abs(s.startedAt - w.startedAt) < 2 * MINUTE && Math.abs(s.endedAt - w.endedAt) < 2 * MINUTE)
