import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { saveMatch } from '@/db/matches'
import { matchTrack, saveCorners } from '@/db/pitches'
import { createTestDb } from '@/db/testDb'
import { saveVenue } from '@/db/venues'
import { saveWorkouts } from '@/db/workouts'
import { emptyMatch } from '@/domain/matches/match'
import { calibrate, rectangle } from '@/domain/telemetry/pitch'
import { readWorkouts } from '@/domain/telemetry/read'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'
import { fit, run } from '@/test/workoutFiles'
import { ticks } from './charts'

const user = userEvent.setup()
const CENTRE = { lat: 35.50045, lng: -81.2 }
const CORNERS = rectangle(CENTRE, 105, 68, 90)
const FILE = fit(run(5400, 10))

async function setup({ role = '1', fieldId = '1', recorded = true, corners = false } = {}) {
  const db = createTestDb()
  await saveVenue(db, {
    name: 'Park',
    address: '',
    location: '35.5, -81.2',
    roundTripMiles: '',
    notes: '',
    fields: [{ name: 'North', surface: 'grass' }],
  })
  await saveMatch(db, {
    ...emptyMatch('2026-09-12', 'America/New_York'),
    myRoleId: role,
    home: 'Reds',
    away: 'Blues',
    time: '14:30',
    fieldId,
  })
  if (recorded) {
    const [workout] = await readWorkouts('a.fit', FILE)
    await saveWorkouts(db, { relPath: 'workouts/a.fit', sha256: 'a', name: 'a.fit' }, [
      { workout, matchIds: [1], suggested: [1] },
    ])
  }
  const fitted = calibrate(CORNERS)
  if (corners && fitted.ok) await saveCorners(db, 1, fitted.values)
  return db
}

test('a field without GPS points is announced, and corners from Apple Maps settle it', async () => {
  const db = await setup()
  renderApp('/', db)
  await user.click(await screen.findByRole('link', { name: 'Park, North' }))
  for (const [i, c] of CORNERS.entries()) {
    const input = await screen.findByLabelText(`Corner ${i + 1}`)
    await user.clear(input)
    await user.type(input, `${c.lat}° N, ${-c.lng}° W`)
  }
  expect(screen.getByText('This pitch is 115 by 74 yards.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save corners' }))
  await screen.findByRole('heading', { name: 'Dashboard' })
  await waitFor(() => expect(screen.queryByText('Fields that need GPS reference points')).toBeNull())
  expect((await matchTrack(db, 1))!.corners).toHaveLength(4)
})

test('corners that make no pitch cannot be saved', async () => {
  renderApp('/pitch/fields/1', await setup())
  const input = await screen.findByLabelText('Corner 1')
  await user.clear(input)
  await user.type(input, '36, -81')
  expect(screen.getByText(/not the size of a pitch/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save corners' })).toBeDisabled()
})

test('with a token there is a satellite picture, credited, and the arrow keys move a corner', async () => {
  const { called } = mockBackend(undefined, {
    has_map_key: () => true,
    satellite_image: () => new Uint8Array([0xff, 0xd8, 0xff]).buffer,
    open_website: () => null,
  })
  renderApp('/pitch/fields/1', await setup({ corners: true }))
  await user.click(await screen.findByRole('button', { name: '© Mapbox' }))
  expect(called('open_website')[0].args).toEqual({ url: 'https://www.mapbox.com/about/maps/' })
  const { lat, lng, ...size } = called('satellite_image')[0].args as Record<string, number>
  expect([Math.abs(lat - CENTRE.lat) < 0.001, Math.abs(lng - CENTRE.lng) < 0.001]).toEqual([true, true])
  expect(size).toEqual({ zoom: 17.25, width: 760, height: 540 })
  const typed = () => screen.getByLabelText<HTMLInputElement>('Corner 1').value.split(', ').map(Number)
  const before = typed()
  fireEvent.keyDown(screen.getByRole('button', { name: /^Corner 1\./ }), { key: 'ArrowUp' })
  expect(typed()[0]).toBeGreaterThan(before[0])
  expect(typed()[1]).toBe(before[1])
})

test('without a token nothing is asked of Mapbox', async () => {
  const { called } = mockBackend()
  renderApp('/pitch/fields/1', await setup())
  expect(await screen.findByText(/add a Mapbox token under Settings, Maps/)).toBeInTheDocument()
  expect(called('satellite_image')).toHaveLength(0)
})

test('a recorded match shows where, how fast and how hard, half by half', async () => {
  renderApp('/matches/1/movement', await setup({ corners: true }))
  const movement = await screen.findByRole('region', { name: 'Movement' })
  const whole = within(movement).getByText('Distance').nextSibling!.textContent!
  expect(within(movement).getByRole('img', { name: 'Where you were on the pitch. Both halves.' })).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Part of the match'), 'First half')
  expect(Number.parseFloat(within(movement).getByText('Distance').nextSibling!.textContent!)).toBeLessThan(
    Number.parseFloat(whole),
  )
  expect(screen.getByRole('img', { name: /^Speed, from/ })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: /^Heart rate, from 120|^Heart rate, from 13/ })).toBeInTheDocument()
})

test('halves are a suggestion until saved, and stay in order', async () => {
  const db = await setup()
  renderApp('/matches/1/movement', db)
  expect(await screen.findByText(/Check them, and save/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText(/^Half time/), { target: { value: '3600000' } })
  expect(Number(screen.getByLabelText<HTMLInputElement>(/^Second half starts/).value)).toBeGreaterThanOrEqual(3_600_000)
  await user.click(screen.getByRole('button', { name: 'Save halves' }))
  expect(await screen.findByText('As you saved them.')).toBeInTheDocument()
  expect((await matchTrack(db, 1))!.halves![1]).toBe(3_600_000)
})

test('a field without corners says so, with the way there', async () => {
  renderApp('/matches/1/movement', await setup())
  expect(await screen.findByRole('link', { name: 'Mark its corners' })).toHaveAttribute('href', '/pitch/fields/1')
})

test('a match without a field asks for one', async () => {
  renderApp('/matches/1/movement', await setup({ fieldId: '' }))
  expect(await screen.findByText(/choose the venue and field of this match under Details/)).toBeInTheDocument()
})

test('a match without a recording says where to add one', async () => {
  renderApp('/matches/1/movement', await setup({ recorded: false }))
  expect(await screen.findByText(/This match has no recording yet/)).toBeInTheDocument()
})

test('the season adds up the recorded matches, by role', async () => {
  const db = await setup({ corners: true })
  const roles = await db.select<{ id: number }>("SELECT id FROM roles WHERE family = 'assistant' LIMIT 1")
  await saveMatch(db, {
    ...emptyMatch('2026-09-12', 'America/New_York'),
    myRoleId: String(roles[0].id),
    home: 'Greens',
    away: 'Golds',
    time: '14:30',
    fieldId: '1',
  })
  const [workout] = await readWorkouts('b.fit', FILE)
  await saveWorkouts(db, { relPath: 'workouts/b.fit', sha256: 'b', name: 'b.fit' }, [
    { workout, matchIds: [2], suggested: [2] },
  ])
  renderApp('/pitch', db)
  expect(await screen.findByText(/miles in 2 matches/)).toBeInTheDocument()
  expect(
    screen.getByRole('img', { name: 'Where you were on the pitch in 1 match. As centre referee.' }),
  ).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Role'), 'As assistant referee')
  expect(screen.getByText(/your touchline is at the bottom/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Reds vs. Blues' })).toHaveAttribute('href', '/matches/1/movement')
  await user.selectOptions(screen.getByLabelText('Measure'), 'Top speed (mph)')
  expect(screen.getByRole('img', { name: 'Top speed (mph), one column for each match' })).toBeInTheDocument()
  const fields = screen.getByRole('region', { name: 'Fields' })
  await waitFor(() => expect(within(fields).getByText('115 by 74 yards')).toBeInTheDocument())
})

test('axis figures are round and hold every value', () => {
  expect(ticks(0, 7.4)).toEqual([0, 2.5, 5, 7.5])
  expect(ticks(118, 181)).toEqual([100, 125, 150, 175, 200])
  expect(ticks(0, 0)).toEqual([0, 0.5])
  expect(ticks(140, 140).length).toBeGreaterThan(1)
})
