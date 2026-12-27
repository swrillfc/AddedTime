import { brief, forecastUrl, hoursOf, inFull, parseLocation, recordUrl, weatherAt } from './weather'

test.each([
  ['35.4737, -81.2546', { lat: 35.4737, lng: -81.2546 }],
  ['35.4737 -81.2546', { lat: 35.4737, lng: -81.2546 }],
  ['35.47370° N, 81.25460° W', { lat: 35.4737, lng: -81.2546 }],
  ['https://maps.apple.com/place?address=Example%20Rd&coordinate=35.4737,-81.2546&name=Example+Park', { lat: 35.4737, lng: -81.2546 }],
  ['https://maps.apple.com/?ll=35.4737%2C-81.2546&q=Example', { lat: 35.4737, lng: -81.2546 }],
  ['https://www.google.com/maps/place/Example+Park/@35.47,-81.25,17z/data=!3d35.4737!4d-81.2546', { lat: 35.4737, lng: -81.2546 }],
  ['https://www.google.com/maps/@35.47,-81.25,17z', { lat: 35.47, lng: -81.25 }],
  ['  ', null],
])('reads a location copied from a map: %s', (text, want) => expect(parseLocation(text)).toEqual({ ok: true, value: want }))

test.each(['Ramsey Creek Park', '35.4', '95.1, -81.2', '35.1, -190', '35.47° N, 81.25° N', 'https://maps.apple/p/abc123', 'https://maps.apple.com/?ll=135,-81'])('refuses %s', (text) =>
  expect(parseLocation(text).ok).toBe(false),
)

const at = (time: string) => Date.parse(`2026-12-20T${time}Z`)
const hourly = {
  time: ['18:00', '19:00', '20:00', '21:00', '22:00'].map((t) => at(t) / 1000),
  temperature_2m: [50, 52.4, 54.6, 53, 51],
  apparent_temperature: [47, 49, 50.2, 50, 48],
  precipitation: [1, 0, 0.1, 0.02, 3],
  weather_code: [3, 3, 61, 95, 95],
  wind_speed_10m: [5, 6, 7.6, 8, 9],
  wind_gusts_10m: [10, 12, 20.4, 30, 40],
  precipitation_probability: [0, 10, 60, 40, 90],
}

test('weather at kickoff, with rain and storms over the match', () => {
  const w = weatherAt(hourly, at('19:30'))!
  expect(w).toEqual({ temperatureF: 55, feelsLikeF: 50, code: 61, windMph: 8, gustMph: 30, rainIn: 0.12, storms: true, chance: 60 })
  expect(brief(w)).toBe('55°F, light rain, 60% chance of rain')
  expect(inFull(w)).toBe('55°F (feels like 50°F), light rain, wind 8 mph with gusts of 30 mph, 60% chance of rain during the match')
  expect(inFull({ ...w, chance: null })).toBe('55°F (feels like 50°F), light rain, wind 8 mph with gusts of 30 mph, 0.12 in of rain during the match')
  expect(inFull({ ...w, chance: null, rainIn: 0, feelsLikeF: 55, gustMph: 9, code: 0 })).toBe('55°F, clear, wind 8 mph')
})

test('nothing when the hour is missing', () => {
  expect(weatherAt(hourly, at('02:00'))).toBeNull()
  expect(weatherAt({ ...hourly, temperature_2m: [null, null, null, null, null] }, at('19:30'))).toBeNull()
})

test('only a rounded position and dates are sent', () => {
  const url = new URL(forecastUrl([{ lat: 35.47374, lng: -81.25461 }, { lat: 36, lng: -80 }]))
  expect(url.host).toBe('api.open-meteo.com')
  expect([url.searchParams.get('latitude'), url.searchParams.get('longitude')]).toEqual(['35.47,36', '-81.25,-80'])
  const old = new URL(recordUrl({ lat: 35.47374, lng: -81.25461 }, Date.parse('2025-06-01T23:30:00Z'), at('19:30')))
  expect(old.host).toBe('archive-api.open-meteo.com')
  expect([old.searchParams.get('start_date'), old.searchParams.get('end_date')]).toEqual(['2025-06-01', '2025-06-02'])
  // The archive lags a few days behind.
  expect(new URL(recordUrl({ lat: 1, lng: 1 }, at('10:00'), at('19:30'))).host).toBe('api.open-meteo.com')
})

test('one place answers with an object, several with a list', () => {
  expect(hoursOf({ hourly })).toEqual([hourly])
  expect(hoursOf([{ hourly }, { hourly }])).toHaveLength(2)
  expect(() => hoursOf({ error: true })).toThrow('The weather service sent something unexpected.')
})
