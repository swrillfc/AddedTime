import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getMatch, saveMatch } from '@/db/matches'
import { createTestDb } from '@/db/testDb'
import type { Db } from '@/db/types'
import { listVenues } from '@/db/venues'
import { emptyMatch } from '@/domain/matches/match'
import { toLocal } from '@/domain/time'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const HOUR = 3600_000
const ZONE = 'America/New_York'

/** A match this many hours from now, and a service that says 55°F and light rain all day. */
async function setUp(hours: number, located = true) {
  const db = createTestDb()
  const { date, time } = toLocal(Date.now() + hours * HOUR, ZONE)
  await db.batch([
    { sql: 'INSERT INTO venues (name, lat, lng) VALUES (?, ?, ?)', params: ['Example Park', located ? 35.5 : null, located ? -81 : null] },
    { sql: 'INSERT INTO fields (venue_id) VALUES (1)', params: [] },
  ])
  const status = hours < 0 ? 'completed' : 'scheduled'
  await saveMatch(db, { ...emptyMatch(date, ZONE), time, status, fieldId: '1', myRoleId: '1', home: 'A', away: 'B' })
  const start = Math.floor(Date.now() / HOUR + hours - 5)
  const all = (v: number) => Array.from({ length: 12 }, () => v)
  const hourly = {
    time: all(0).map((_, i) => (start + i) * 3600), temperature_2m: all(55), apparent_temperature: all(50), precipitation: all(0.1),
    weather_code: all(61), wind_speed_10m: all(8), wind_gusts_10m: all(20), precipitation_probability: all(60),
  }
  return { db, ...mockBackend(undefined, { fetch_json: () => ({ hourly }) }) }
}
const open = (path: string, db: Db) => renderApp(path, db)

test('the next assignment shows its forecast', async () => {
  const { db } = await setUp(30)
  open('/', db)
  expect(await screen.findByText('55°F, light rain, 60% chance of rain')).toBeInTheDocument()
})

test('a played match gets its weather logged, and fills the form only when asked', async () => {
  const { db, called } = await setUp(-30)
  open('/matches/1', db)
  expect(await screen.findByText(/^At kickoff: 55°F .*0\.2 in of rain during the match\.$/)).toBeInTheDocument()
  expect(screen.getByLabelText('Weather')).toHaveValue('')
  await user.click(screen.getByRole('button', { name: 'Fill in weather and temperature' }))
  expect(screen.getByLabelText('Weather')).toHaveValue('Light rain')
  expect(screen.getByLabelText('Temperature (°F)')).toHaveValue('55')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(async () => expect((await getMatch(db, 1))!.weather).toBe('Light rain'))
  expect(called('fetch_json')).toHaveLength(1)
})

test('a venue without a location says what to do', async () => {
  const { db, called } = await setUp(30, false)
  open('/matches/1', db)
  expect(await screen.findByText(/Example Park has no location yet/)).toBeInTheDocument()
  expect(called('fetch_json')).toEqual([])
})

test('a failed forecast does not get in the way', async () => {
  const { db } = await setUp(30)
  mockBackend(undefined, { fetch_json: () => Promise.reject('No connection.') })
  open('/matches/1', db)
  expect(await screen.findByText('The forecast could not be loaded. No connection.')).toBeInTheDocument()
  expect(screen.getByLabelText('Weather')).toBeEnabled()
})

test('a park is looked up in Apple Maps, and its link pasted back', async () => {
  const db = createTestDb()
  const { called } = mockBackend(undefined, { open_in_maps: () => null })
  open('/settings/venues', db)
  await user.click(await screen.findByRole('button', { name: 'Add venue' }))
  await user.type(screen.getByLabelText('Name'), 'Example Park')
  await user.type(screen.getByLabelText('Address'), 'Denver, NC')
  await user.click(screen.getByRole('button', { name: 'Look up in Apple Maps' }))
  await waitFor(() => expect(called('open_in_maps')[0].args).toEqual({ search: 'Example Park, Denver, NC' }))
  await user.click(screen.getByLabelText('Location (latitude, longitude)'))
  await user.paste('https://maps.apple.com/place?coordinate=35.4737,-81.2546&name=Example+Park')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await listVenues(db))[0]).toMatchObject({ lat: 35.4737, lng: -81.2546 }))
})

test('a venue is found from its address', async () => {
  const db = createTestDb()
  let matches: unknown[] = []
  const { called } = mockBackend(undefined, { fetch_json: () => ({ result: { addressMatches: matches } }) })
  open('/settings/venues', db)
  await user.click(await screen.findByRole('button', { name: 'Add venue' }))
  await user.type(screen.getByLabelText('Name'), 'Example Park')
  await user.type(screen.getByLabelText('Address'), '600 E 4th St, Charlotte')
  await user.click(screen.getByRole('button', { name: 'Find from address' }))
  expect(await screen.findByText(/This address was not found/)).toBeInTheDocument()
  matches = [{ matchedAddress: '600 E 4TH ST, CHARLOTTE, NC, 28202', coordinates: { x: -80.839212861788, y: 35.222019006959 } }]
  await user.click(screen.getByRole('button', { name: 'Find from address' }))
  expect(await screen.findByText('Found 600 E 4TH ST, CHARLOTTE, NC, 28202.')).toBeInTheDocument()
  expect(screen.getByLabelText('Location (latitude, longitude)')).toHaveValue('35.22202, -80.83921')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await listVenues(db))[0]).toMatchObject({ lat: 35.22202, lng: -80.83921 }))
  expect(new URL(called('fetch_json')[0].args.url as string).host).toBe('geocoding.geo.census.gov')
})
