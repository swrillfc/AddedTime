import { emptyMatch } from '@/domain/matches/match'
import type { Weather } from '@/domain/weather'
import { saveMatch } from './matches'
import { createTestDb } from './testDb'
import type { Db } from './types'
import { matchesToForecast, matchesToLog, matchWeather, saveWeather } from './weather'

const NOW = Date.parse('2026-12-27T17:00:00Z')
const weather: Weather = { temperatureF: 55, feelsLikeF: 50, code: 61, windMph: 8, gustMph: 30, rainIn: 0.12, storms: true, chance: null }

async function seeded(): Promise<Db> {
  const db = createTestDb()
  await db.batch([
    { sql: "INSERT INTO venues (name, lat, lng) VALUES ('Example Park', 35.5, -81), ('Nowhere', NULL, NULL)", params: [] },
    { sql: "INSERT INTO fields (venue_id) VALUES (1), (2)", params: [] },
  ])
  const add = (date: string, over = {}) =>
    saveMatch(db, { ...emptyMatch(date, 'America/New_York'), time: '14:30', fieldId: '1', myRoleId: '1', home: 'A', away: 'B', ...over })
  await add('2026-12-20', { status: 'completed' }) // 1
  await add('2026-12-20', { status: 'cancelled' }) // 2
  await add('2026-12-20', { fieldId: '2' }) // 3
  await add('2026-12-20', { time: '' }) // 4
  await add('2026-12-30') // 5
  await add('2027-02-01') // 6, too far ahead
  await add('2026-12-27', { time: '11:30' }) // 7, under way
  return db
}
const ids = (rows: { id: number }[]) => rows.map((r) => r.id)

test('finds what to forecast and what to log', async () => {
  const db = await seeded()
  expect(ids(await matchesToForecast(db, NOW))).toEqual([7, 5])
  expect(await matchesToLog(db, NOW)).toEqual([{ id: 1, kickoffAt: Date.parse('2026-12-20T19:30:00Z'), lat: 35.5, lng: -81 }])
})

test('logged once, and again when the match moves', async () => {
  const db = await seeded()
  const [match] = await matchesToLog(db, NOW)
  await saveWeather(db, [{ match, weather }], NOW)
  expect(await matchesToLog(db, NOW)).toEqual([])
  expect((await matchWeather(db, 1))!.logged).toEqual(weather)
  await db.batch([{ sql: 'UPDATE matches SET kickoff_at = kickoff_at + 7200000 WHERE id = 1', params: [] }])
  expect((await matchWeather(db, 1))!.logged).toBeNull()
  const [moved] = await matchesToLog(db, NOW)
  await saveWeather(db, [{ match: moved, weather: { ...weather, temperatureF: 40 } }], NOW)
  expect((await matchWeather(db, 1))!.logged!.temperatureF).toBe(40)
})
