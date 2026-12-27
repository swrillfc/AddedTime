import type { MatchStatus } from '@/domain/matches/values'
import { FORECAST_AHEAD, MATCH_LENGTH, type Place, type Weather } from '@/domain/weather'
import type { Db } from './types'

export type LocatedMatch = Place & { id: number; kickoffAt: number }

const LOCATED = `SELECT m.id, m.kickoff_at AS kickoffAt, v.lat, v.lng FROM matches m
  JOIN fields f ON f.id = m.field_id JOIN venues v ON v.id = f.venue_id AND v.lat IS NOT NULL AND v.lng IS NOT NULL`
/** What was looked up, unless the match or its venue has moved since. */
const LOGGED = `LEFT JOIN match_weather w ON w.match_id = m.id AND w.kickoff_at = m.kickoff_at
  AND w.lat = v.lat AND w.lng = v.lng`

/** Scheduled matches near enough for a forecast, including one under way. */
export const matchesToForecast = (db: Db, now: number) =>
  db.select<LocatedMatch>(
    `${LOCATED} WHERE m.status = 'scheduled' AND m.kickoff_at BETWEEN ? AND ? ORDER BY m.kickoff_at`,
    [now - MATCH_LENGTH, now + FORECAST_AHEAD],
  )

/** Matches that are over, whose weather is not known yet. Newest first, a few at a time. */
export const matchesToLog = (db: Db, now: number) =>
  db.select<LocatedMatch>(
    `${LOCATED} ${LOGGED}
     WHERE m.status IN ('scheduled', 'completed', 'abandoned', 'suspended') AND m.kickoff_at < ? AND w.match_id IS NULL
     ORDER BY m.kickoff_at DESC LIMIT 25`,
    [now - 1.5 * MATCH_LENGTH],
  )

export async function saveWeather(db: Db, found: { match: LocatedMatch; weather: Weather }[], now: number): Promise<void> {
  if (!found.length) return
  await db.batch(
    found.map(({ match: m, weather: w }) => ({
      sql: `INSERT OR REPLACE INTO match_weather (match_id, kickoff_at, lat, lng, temperature_f, feels_like_f, code,
              wind_mph, gust_mph, rain_in, storms, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        m.id, m.kickoffAt, m.lat, m.lng, w.temperatureF, w.feelsLikeF, w.code, w.windMph, w.gustMph, w.rainIn, w.storms, now,
      ],
    })),
  )
}

export type MatchWeather = {
  status: MatchStatus
  kickoffAt: number | null
  venue: string | null
  located: boolean
  logged: Weather | null
}

export async function matchWeather(db: Db, id: number): Promise<MatchWeather | null> {
  type Row = Omit<Weather, 'storms' | 'temperatureF' | 'chance'> & {
    status: MatchStatus
    kickoffAt: number | null
    venue: string | null
    located: 0 | 1
    storms: 0 | 1
    temperatureF: number | null
  }
  const [row] = await db.select<Row>(
    `SELECT m.status, m.kickoff_at AS kickoffAt, v.name AS venue, v.lat IS NOT NULL AS located,
            w.temperature_f AS temperatureF, w.feels_like_f AS feelsLikeF, w.code, w.wind_mph AS windMph,
            w.gust_mph AS gustMph, w.rain_in AS rainIn, w.storms
     FROM matches m LEFT JOIN fields f ON f.id = m.field_id LEFT JOIN venues v ON v.id = f.venue_id ${LOGGED}
     WHERE m.id = ?`,
    [id],
  )
  if (!row) return null
  const { status, kickoffAt, venue, located, temperatureF, storms, ...rest } = row
  return {
    status,
    kickoffAt,
    venue,
    located: !!located,
    logged: temperatureF === null ? null : { ...rest, temperatureF, storms: !!storms, chance: null },
  }
}
