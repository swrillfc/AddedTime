import { density, type Grid, type Stay } from './density'
import { detectHalves, type Halves, plannedHalves, type Span, spans, stays, summarise, type Totals } from './movement'
import { calibrate, type Corners } from './pitch'
import type { Point } from './workout'

export type Track = {
  startedAt: number
  endedAt: number
  kickoffAt: number | null
  halfMinutes: number
  corners: Corners | null
  halves: Halves | null
  points: Point[]
}
export type HalvesFrom = 'saved' | 'movement' | 'clock'

/** The halves as saved, or the best the recording and the clock can tell. */
export function halvesOf(track: Track): { halves: Halves; from: HalvesFrom } {
  if (track.halves) return { halves: track.halves, from: 'saved' }
  const kickoff = track.kickoffAt === null ? null : track.kickoffAt - track.startedAt
  const found = detectHalves(track.points, { halfMinutes: track.halfMinutes, kickoff })
  if (found) return { halves: found, from: 'movement' }
  return { halves: plannedHalves(kickoff ?? 0, track.halfMinutes, track.endedAt - track.startedAt), from: 'clock' }
}

export type OnPitch = { stays: Stay[]; length: number; width: number }

/** Null until the field has its corners. */
export function onPitch(track: Track, within: Span[]): OnPitch | null {
  const fitted = track.corners && calibrate(track.corners)
  if (!fitted?.ok) return null
  const { length, width } = fitted.values
  return { stays: stays(track.points, within, fitted.values), length, width }
}

/** An assistant's matches are turned so that the touchline worked is always the near one. */
function turned({ stays, length, width }: OnPitch): Stay[] {
  const total = stays.reduce((sum, s) => sum + s.seconds, 0)
  const across = stays.reduce((sum, s) => sum + s.y * s.seconds, 0) / total
  return across > width / 2 ? stays.map((s) => ({ ...s, x: length - s.x, y: width - s.y })) : stays
}

export type MatchReading = { totals: Totals; grid: Grid | null }

/** What one match adds to the season. */
export function readMatch(track: Track, assistant: boolean): MatchReading {
  const within = spans(halvesOf(track).halves)
  const there = onPitch(track, within)
  const grid = there?.stays.length ? density(assistant ? turned(there) : there.stays, there.length, there.width) : null
  return { totals: summarise(track.points, within), grid }
}
