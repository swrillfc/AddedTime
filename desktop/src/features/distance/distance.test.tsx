import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getSetting, saveSetting } from '@/db/settings'
import { createTestDb } from '@/db/testDb'
import { listVenues, saveVenue } from '@/db/venues'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const HOME = { address: '1 Main St', place: { lat: 35.47, lng: -81.25 } }
const venue = {
  name: 'Park',
  address: '',
  location: '35.9, -80.8',
  roundTripMiles: '',
  notes: '',
  fields: [{ name: '1', surface: 'grass' as const }],
}

test('home and the key are saved, and the key is never shown again', async () => {
  const db = createTestDb()
  let key: unknown = null
  mockBackend(undefined, {
    has_route_key: () => key !== null,
    set_route_key: (args) => ((key = args.key), null),
  })
  renderApp('/settings/home', db)
  await user.type(await screen.findByLabelText('Location (latitude, longitude)'), '35.47, -81.25')
  await user.click(screen.getByRole('button', { name: 'Save home' }))
  await waitFor(async () => expect(await getSetting(db, 'home')).toEqual({ address: '', place: HOME.place }))
  await user.type(screen.getByLabelText('openrouteservice key'), ' abc ')
  await user.click(screen.getByRole('button', { name: 'Save key' }))
  expect(await screen.findByText('A key is saved in the Keychain.')).toBeInTheDocument()
  expect(key).toBe('abc')
  expect(screen.queryByDisplayValue(/abc/)).toBeNull()
  expect(await getSetting(db, 'route_key')).toBeNull()
  await user.click(await button('Remove key'))
  await screen.findByLabelText('openrouteservice key')
  expect(key).toBeNull()
})

test('a venue gets its round trip from home, to check before saving', async () => {
  const db = createTestDb()
  await saveSetting(db, 'home', HOME)
  await saveVenue(db, venue)
  const { called } = mockBackend(undefined, { has_route_key: () => true, round_trip: () => 65178 })
  renderApp('/settings/venues', db)
  await user.click(await button('Edit Park'))
  await user.click(await button('Look up distance'))
  await waitFor(() => expect(screen.getByLabelText('Round trip from home (miles)')).toHaveValue('40.5'))
  expect(screen.getByText('© openrouteservice by HeiGIT | Data from OpenStreetMap')).toBeInTheDocument()
  expect(called('round_trip')[0].args).toEqual({ home: HOME.place, venue: { lat: 35.9, lng: -80.8 } })
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await listVenues(db))[0].round_trip_miles).toBe(40.5))
})

test('without home or a key nothing is sent, and the form says where to add them', async () => {
  const db = createTestDb()
  await saveVenue(db, venue)
  const { called } = mockBackend(undefined, { has_route_key: () => false })
  renderApp('/settings/venues', db)
  await user.click(await button('Edit Park'))
  expect(await screen.findByText(/add your home and a free key under Settings, Home & Distances/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Look up distance' })).toBeNull()
  expect(called('round_trip')).toEqual([])
})

test('a failed lookup leaves the miles you typed', async () => {
  const db = createTestDb()
  await saveSetting(db, 'home', HOME)
  await saveVenue(db, { ...venue, roundTripMiles: '12' })
  mockBackend(undefined, { has_route_key: () => true, round_trip: () => Promise.reject('No road was found.') })
  renderApp('/settings/venues', db)
  await user.click(await button('Edit Park'))
  await user.click(await button('Look up distance'))
  expect(await screen.findByText(/No road was found/)).toBeInTheDocument()
  expect(screen.getByLabelText('Round trip from home (miles)')).toHaveValue('12')
})
