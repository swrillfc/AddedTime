export type Place = { lat: number; lng: number }

export type Weather = {
  /** At kickoff. */
  temperatureF: number
  feelsLikeF: number
  code: number
  windMph: number
  /** Over the two hours from kickoff, as are the rest. */
  gustMph: number
  rainIn: number
  storms: boolean
  /** Percent, for a forecast only. */
  chance: number | null
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** How long a match is taken to last. */
export const MATCH_LENGTH = 2 * HOUR
export const FORECAST_AHEAD = 15 * DAY

/** The place in a link copied from Apple Maps or Google Maps. */
function inLink(link: string): string | null {
  const url = URL.parse(link)
  if (!url) return null
  const pin = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(url.pathname) ?? /@(-?[\d.]+),(-?[\d.]+)/.exec(url.pathname)
  return pin ? `${pin[1]}, ${pin[2]}` : (url.searchParams.get('coordinate') ?? url.searchParams.get('ll'))
}

/** Reads "35.47, -81.25", "35.47° N, 81.25° W" as Apple Maps copies it, or a link to a place. */
export function parseLocation(typed: string): { ok: true; value: Place | null } | { ok: false } {
  if (!typed.trim()) return { ok: true, value: null }
  const text = /^\s*https?:/i.test(typed) ? (inLink(typed.trim()) ?? '') : typed
  const found = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?[\s,]+(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i.exec(text)
  if (!found) return { ok: false }
  const lat = Number(found[1]) * (/s/i.test(found[2] ?? '') ? -1 : 1)
  const lng = Number(found[3]) * (/w/i.test(found[4] ?? '') ? -1 : 1)
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { ok: true, value: { lat, lng } } : { ok: false }
}

/** To about a yard. */
export const formatLocation = ({ lat, lng }: Place) => `${Number(lat.toFixed(5))}, ${Number(lng.toFixed(5))}`

const FIELDS = [
  'temperature_2m', 'apparent_temperature', 'precipitation', 'weather_code', 'wind_speed_10m', 'wind_gusts_10m',
] as const
export type Hourly = { time: number[]; precipitation_probability?: (number | null)[] } & Record<
  (typeof FIELDS)[number],
  (number | null)[]
>

function address(host: string, path: string, places: Place[], extra: Record<string, string>): string {
  // About half a mile: finer than the weather is known, and no more than the service needs.
  const round = (n: number) => String(Number(n.toFixed(2)))
  const query = new URLSearchParams({
    latitude: places.map((p) => round(p.lat)).join(','),
    longitude: places.map((p) => round(p.lng)).join(','),
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timeformat: 'unixtime',
    timezone: 'GMT',
    ...extra,
  })
  return `https://${host}/v1/${path}?${query}`
}

export const forecastUrl = (places: Place[]) =>
  address('api.open-meteo.com', 'forecast', places, {
    hourly: [...FIELDS, 'precipitation_probability'].join(','),
    forecast_days: '16',
  })

/** The archive is a few days behind, so the last week comes from the forecast service. */
export function recordUrl(place: Place, kickoffAt: number, now: number): string {
  const day = (at: number) => new Date(at).toISOString().slice(0, 10)
  const extra = { hourly: FIELDS.join(','), start_date: day(kickoffAt), end_date: day(kickoffAt + MATCH_LENGTH) }
  return now - kickoffAt > 7 * DAY
    ? address('archive-api.open-meteo.com', 'archive', [place], extra)
    : address('api.open-meteo.com', 'forecast', [place], extra)
}

/** The hours for each place asked for, in the same order. */
export function hoursOf(reply: unknown): Hourly[] {
  const list = (Array.isArray(reply) ? reply : [reply]) as { hourly?: Hourly }[]
  if (!list.every((r) => Array.isArray(r?.hourly?.time) && FIELDS.every((f) => Array.isArray(r.hourly![f]))))
    throw new Error('The weather service sent something unexpected.')
  return list.map((r) => r.hourly!)
}

/** Null when the reply does not reach this match. */
export function weatherAt(hourly: Hourly, kickoffAt: number): Weather | null {
  const start = hourly.time.indexOf((Math.round(kickoffAt / HOUR) * HOUR) / 1000)
  if (start < 0) return null
  const [temperature, feelsLike, , code, wind] = FIELDS.map((f) => hourly[f][start])
  if (temperature == null || feelsLike == null || code == null || wind == null) return null

  // Rain is given for the hour that ends at each time.
  const during = hourly.time.flatMap((t, i) => (t * 1000 > kickoffAt && t * 1000 <= kickoffAt + MATCH_LENGTH ? [i] : []))
  const values = (list: (number | null)[] = []) => during.map((i) => list[i]).filter((v) => v != null)
  const chances = values(hourly.precipitation_probability)
  return {
    temperatureF: Math.round(temperature),
    feelsLikeF: Math.round(feelsLike),
    code,
    windMph: Math.round(wind),
    gustMph: Math.round(Math.max(wind, ...values(hourly.wind_gusts_10m))),
    rainIn: Number(values(hourly.precipitation).reduce((sum, v) => sum + v, 0).toFixed(2)),
    storms: [code, ...values(hourly.weather_code)].some((c) => c >= 95),
    chance: chances.length ? Math.max(...chances) : null,
  }
}

const WORDS: Record<number, string> = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail',
}
/** WMO code 61 is "Light rain". */
export const inWords = (code: number) => WORDS[code] ?? 'Unknown'

/** "55°F, light rain, 60% chance of rain" */
export const brief = (w: Weather) =>
  [`${w.temperatureF}°F`, inWords(w.code).toLowerCase(), w.chance !== null && `${w.chance}% chance of rain`]
    .filter(Boolean)
    .join(', ')

export function inFull(w: Weather): string {
  const feels = w.feelsLikeF === w.temperatureF ? '' : ` (feels like ${w.feelsLikeF}°F)`
  const gusts = w.gustMph >= w.windMph + 10 ? ` with gusts of ${w.gustMph} mph` : ''
  return [
    `${w.temperatureF}°F${feels}`,
    inWords(w.code).toLowerCase(),
    `wind ${w.windMph} mph${gusts}`,
    w.chance !== null && `${w.chance}% chance of rain during the match`,
    w.chance === null && w.rainIn > 0 && `${w.rainIn} in of rain during the match`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** The US Census Bureau's address finder. */
export const addressUrl = (typed: string) =>
  `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?${new URLSearchParams({
    address: typed.trim(),
    benchmark: 'Public_AR_Current',
    format: 'json',
  })}`

export function foundAddress(reply: unknown): { address: string; place: Place } | null {
  type Reply = { result?: { addressMatches?: { matchedAddress: string; coordinates: { x: number; y: number } }[] } }
  const match = (reply as Reply)?.result?.addressMatches?.[0]
  return match ? { address: match.matchedAddress, place: { lat: match.coordinates.y, lng: match.coordinates.x } } : null
}
