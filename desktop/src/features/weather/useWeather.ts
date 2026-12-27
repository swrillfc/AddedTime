import { useQuery, useQueryClient } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { useDb } from '@/app/DbGate'
import { type LocatedMatch, matchesToForecast, matchesToLog, matchWeather, saveWeather } from '@/db/weather'
import { forecastUrl, hoursOf, recordUrl, type Weather, weatherAt } from '@/domain/weather'

/** The app fetches, not the page, which may only talk to the app. */
export const fetchJson = (url: string) =>
  invoke<unknown>('fetch_json', { url }).catch((e) => {
    throw new Error(String(e))
  })

const HOUR = 60 * 60 * 1000

async function forecasts(matches: LocatedMatch[]): Promise<Map<number, Weather>> {
  const found = new Map<number, Weather>()
  if (!matches.length) return found
  const key = (m: LocatedMatch) => `${m.lat},${m.lng}`
  const places = [...new Map(matches.map((m) => [key(m), m])).values()].slice(0, 50) // soonest first
  const hours = hoursOf(await fetchJson(forecastUrl(places)))
  const byPlace = new Map(places.map((p, i) => [key(p), hours[i]]))
  for (const m of matches) {
    const at = byPlace.get(key(m))
    const weather = at && weatherAt(at, m.kickoffAt)
    if (weather) found.set(m.id, weather)
  }
  return found
}

/** The forecast for each scheduled match it reaches, by match. Asked for again when an hour old. */
export function useForecasts() {
  const db = useDb()
  const matches = useQuery({ queryKey: ['to forecast'], queryFn: () => matchesToForecast(db, Date.now()) })
  return useQuery({
    queryKey: ['forecast', matches.data],
    queryFn: () => forecasts(matches.data!),
    enabled: !!matches.data,
    staleTime: HOUR,
    refetchInterval: HOUR,
  })
}

export function useMatchWeather(id: number) {
  const db = useDb()
  return useQuery({ queryKey: ['match weather', id], queryFn: () => matchWeather(db, id) })
}

/** Looks up the weather of matches that are over. Runs at the start and after every change. */
export function useLogWeather() {
  const db = useDb()
  const client = useQueryClient()
  return useQuery({
    queryKey: ['log weather'],
    refetchInterval: HOUR,
    queryFn: async () => {
      const now = Date.now()
      const found: Parameters<typeof saveWeather>[1] = []
      try {
        for (const match of await matchesToLog(db, now)) {
          const [hours] = hoursOf(await fetchJson(recordUrl(match, match.kickoffAt, now)))
          const weather = weatherAt(hours, match.kickoffAt)
          if (weather) found.push({ match, weather })
        }
      } finally {
        await saveWeather(db, found, now) // what was found before a failure too
        if (found.length) await client.invalidateQueries({ queryKey: ['match weather'] })
      }
      return found.length
    },
  })
}
