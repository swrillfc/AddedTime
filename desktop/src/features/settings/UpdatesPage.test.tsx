import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createTestDb } from '@/db/testDb'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const about = () => ({ version: '0.1.0', updates: true })
const found = () => ({ version: '0.2.0', notes: 'Adds fees and mileage.' })

test('a new version is mentioned in the sidebar and installs after a warning that the app restarts', async () => {
  let finish = () => {}
  const { called } = mockBackend(undefined, {
    about_app: about,
    check_for_update: found,
    install_update: () => new Promise<void>((done) => (finish = done)),
  })
  renderApp('/')
  await user.click(await screen.findByRole('link', { name: 'Version 0.2.0 is available' }))
  expect(await screen.findByText('Adds fees and mileage.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Install update' }))
  const dialog = await screen.findByRole('dialog', { name: 'Install version 0.2.0?' })
  expect(dialog).toHaveTextContent('backs up')
  expect(called('install_update')).toHaveLength(0)
  await user.click(within(dialog).getByRole('button', { name: 'Install and restart' }))
  await waitFor(() => expect(called('install_update')).toHaveLength(1))
  // The app is about to restart, so nothing else can be started meanwhile.
  await user.keyboard('{Escape}')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Installing…' })).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  finish()
})

test('a failed install says why and can be tried again', async () => {
  mockBackend(undefined, {
    about_app: about,
    check_for_update: found,
    install_update: () => Promise.reject('No backup could be saved, so nothing was installed. /usb is not available.'),
  })
  renderApp('/settings/updates')
  await user.click(await screen.findByRole('button', { name: 'Install update' }))
  await user.click(await screen.findByRole('button', { name: 'Install and restart' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('/usb is not available.')
  expect(screen.getByRole('button', { name: 'Install and restart' })).toBeEnabled()
})

test('unsaved changes hold an update back, because the restart would lose them', async () => {
  mockBackend(undefined, { about_app: about, check_for_update: found })
  renderApp('/matches/new', createTestDb())
  await user.type(await screen.findByLabelText(/home team/i), 'Lakeside')
  await user.click(screen.getByRole('link', { name: 'Version 0.2.0 is available' }))
  await user.click(await screen.findByRole('button', { name: 'Install update' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('A match has changes that are not saved')
  expect(within(dialog).getByRole('button', { name: 'Install and restart' })).toBeDisabled()
})

test('says when the app is up to date, and when it could not look', async () => {
  let answer: () => unknown = () => null
  mockBackend(undefined, { about_app: about, check_for_update: () => answer() })
  renderApp('/settings/updates')
  expect(await screen.findByText('Version 0.1.0')).toBeInTheDocument()
  expect(await screen.findByText('This is the newest version.')).toBeInTheDocument()
  answer = () => Promise.reject('No connection.')
  await user.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No connection.')
  expect(screen.queryByText('This is the newest version.')).toBeNull()
})

test('a copy built by hand does not look for updates', async () => {
  const { called } = mockBackend()
  renderApp('/settings/updates')
  expect(await screen.findByText(/built from the source code/)).toBeInTheDocument()
  expect(called('check_for_update')).toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
})
