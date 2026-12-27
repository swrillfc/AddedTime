import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createTestDb } from '@/db/testDb'
import { listVenues, saveVenue } from '@/db/venues'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()

test('a new venue starts with one field named Main', async () => {
  const db = createTestDb()
  renderApp('/settings/venues', db)
  await user.click(await screen.findByRole('button', { name: 'Add venue' }))
  expect(screen.getByLabelText('Field 1 name')).toHaveValue('Main')
  await user.type(screen.getByLabelText('Name'), 'Example Park')
  await user.click(screen.getByRole('button', { name: 'Add field' }))
  await user.type(screen.getByLabelText('Field 2 name'), 'Stadium')
  await user.selectOptions(screen.getByLabelText('Field 2 surface'), 'Turf')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  const row = (await screen.findByRole('cell', { name: 'Example Park' })).closest('tr')!
  expect(row).toHaveTextContent('Main, Stadium')
  expect((await listVenues(db))[0].fields.map((f) => f.surface)).toEqual(['grass', 'turf'])
})

test('a venue with matches is archived, not deleted', async () => {
  const db = createTestDb()
  await saveVenue(db, { name: 'Old Park', address: '', location: '', roundTripMiles: '', notes: '', fields: [{ name: 'Main', surface: 'grass' }] })
  await db.batch([
    {
      sql: `INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, field_id, created_at, updated_at)
            VALUES ('2026-09-12', 'America/New_York', 1, 'A', 'B', 1, 0, 0)`,
      params: [],
    },
  ])
  renderApp('/settings/venues', db)
  await user.click(await screen.findByRole('button', { name: 'Delete Old Park' }))
  const dialog = screen.getByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
  expect(await within(dialog).findByText(/Used by 1 match, so it cannot be deleted/)).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Archive' }))
  await waitFor(() => expect(screen.queryByRole('cell', { name: 'Old Park' })).toBeNull())
  await user.click(screen.getByRole('switch', { name: 'Show archived' }))
  expect(await screen.findByRole('cell', { name: 'Old Park' })).toBeInTheDocument()
})
