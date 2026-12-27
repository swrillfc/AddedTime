import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { saveMatch } from '@/db/matches'
import { listRegistrations, listRequirements, saveRegistration } from '@/db/registrations'
import { createTestDb } from '@/db/testDb'
import { emptyMatch } from '@/domain/matches/match'
import { addDays, emptyRegistration, today } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const date = async (label: string, value: string) => {
  const field = screen.getByLabelText(label)
  await user.clear(field)
  if (value) await user.type(field, value)
}

test('add an association with its league, then a requirement that counts towards it', async () => {
  const db = createTestDb()
  await db.batch([{ sql: "INSERT INTO leagues (name) VALUES ('College')", params: [] }])
  renderApp('/registrations', db)
  await user.click(await screen.findByRole('button', { name: 'Add registration' }))
  await user.type(screen.getByLabelText('Association'), 'NISOA')
  await date('Expires', addDays(today(), 20))
  await user.click(screen.getByLabelText('College'))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('expires in 20 days')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Add requirement' }))
  await user.type(screen.getByLabelText('Requirement'), 'SafeSport')
  await user.click(screen.getByLabelText('NISOA'))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect((await listRegistrations(db))[0].leagueIds).toEqual([1])
  expect((await listRequirements(db))[0].registrationIds).toEqual([1])
  const row = (await screen.findByRole('button', { name: 'Edit SafeSport' })).closest('tr')!
  expect(row).toHaveTextContent('NISOA')
  expect(row).toHaveTextContent('No date yet')
})

test('the dashboard shows what is due even without matches, and renewing clears it', async () => {
  const db = createTestDb()
  const expires = addDays(today(), 5)
  await saveRegistration(db, { ...emptyRegistration(), name: 'NCHSAA', expiresOn: expires })
  renderApp('/', db)
  const due = await screen.findByRole('region', { name: 'Renewals' })
  expect(due).toHaveTextContent(`NCHSAA expires in 5 days${formatDate(expires)}`)
  await user.click(within(due).getByRole('link', { name: 'NCHSAA' }))
  await user.click(await screen.findByRole('button', { name: 'Renew NCHSAA' }))
  expect(screen.getByLabelText('Starts')).toHaveValue(addDays(expires, 1))
  await user.click(screen.getByRole('button', { name: 'Renew' }))
  await waitFor(() => expect(screen.queryByText('expires in 5 days')).toBeNull())
  await user.click(screen.getByRole('link', { name: 'Dashboard' }))
  await screen.findByRole('heading', { name: 'Dashboard' })
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Renewals' })).toBeNull())
})

test('a match after the expiry says so', async () => {
  const db = createTestDb()
  await db.batch([{ sql: "INSERT INTO leagues (name) VALUES ('College')", params: [] }])
  await saveRegistration(db, { ...emptyRegistration(), name: 'NISOA', expiresOn: '2026-12-31', leagueIds: [1] })
  await saveMatch(db, { ...emptyMatch('2027-01-02', 'America/New_York'), leagueId: '1', myRoleId: '1', home: 'A', away: 'B' })
  renderApp('/matches/1', db)
  expect(await screen.findByText('Your NISOA registration expires on December 31, 2026, before this match.')).toBeInTheDocument()
})

test('a website opens outside the app', async () => {
  const { called } = mockBackend(undefined, { open_website: () => null })
  const db = createTestDb()
  await saveRegistration(db, { ...emptyRegistration(), name: 'CRO', website: 'https://example.org' })
  renderApp('/registrations', db)
  await user.click(await screen.findByRole('button', { name: 'Website of CRO' }))
  await waitFor(() => expect(called('open_website')[0].args.url).toBe('https://example.org/'))
})
