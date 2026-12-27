import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { lastRun, mockBackend, status } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const row = async (name: string) => (await screen.findByRole('switch', { name })).closest('li')!

test('shows each place with its last result, and a failure in words', async () => {
  const now = status({
      places: [...status().places, { id: '/Volumes/USB', kind: 'folder', path: '/Volumes/USB' }],
      last: {
        mac: lastRun({ savedAt: new Date(2026, 8, 12, 14, 30).getTime() }),
        '/Volumes/USB': lastRun({ savedAt: null, error: '/Volumes/USB is not available.' }),
      },
    })
  mockBackend(now, { back_up: () => now }) // the automatic one at start changes nothing
  renderApp('/settings/backup')
  expect(await row('This Mac')).toHaveTextContent('Saved September 12, 2026 at 2:30 PM')
  expect(await row('/Volumes/USB')).toHaveTextContent('/Volumes/USB is not available.')
  expect(await row('iCloud Drive')).toHaveTextContent('Off')
  // Its real path means nothing to anyone.
  expect(await row('iCloud Drive')).toHaveTextContent('Added Time Backups')
  expect(await row('iCloud Drive')).not.toHaveTextContent('CloudDocs')
  expect(await row('Google Drive')).toHaveTextContent('Not found on this Mac')
  expect(screen.getByRole('switch', { name: 'Google Drive' })).toBeDisabled()
  // A failure is also mentioned outside this page.
  expect(screen.getByRole('link', { name: /last backup had a problem/i })).toBeInTheDocument()
})

test('backs up on request', async () => {
  const { called } = mockBackend(status({ last: {} }), {})
  renderApp('/settings/backup')
  const button = await screen.findByRole('button', { name: 'Back up now' })
  await user.click(button)
  await waitFor(() => expect(called('back_up').some((c) => c.args.trigger === 'manual')).toBe(true))
  await waitFor(async () => expect(await row('This Mac')).toHaveTextContent(/Saved today at/))
})

test('a cloud place suggests a password before anything is saved there', async () => {
  const { called } = mockBackend()
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('switch', { name: 'iCloud Drive' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add a password?' })
  expect(called('set_backup_places')).toHaveLength(0)
  expect(called('back_up')).toHaveLength(0)
  await user.click(within(dialog).getByRole('button', { name: 'Not now' }))
  await waitFor(() => expect(screen.getByRole('switch', { name: 'iCloud Drive' })).toBeChecked())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(called('set_backup_places')[0].args.places).toEqual([
    status().places[0],
    { id: 'icloud', kind: 'icloud', path: status().found[1].path },
  ])
  await waitFor(() => expect(called('back_up').length).toBe(1)) // a new place gets its first copy now
})

test('choosing a password for a cloud place saves it before the first copy', async () => {
  const { calls } = mockBackend()
  renderApp('/settings/backup')
  const cloud = await screen.findByRole('switch', { name: 'iCloud Drive' })
  await user.click(cloud)
  await user.click(await screen.findByRole('button', { name: 'Set password' }))
  // Backing out leaves the place off.
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  expect(cloud).not.toBeChecked()

  await user.click(cloud)
  await user.click(await screen.findByRole('button', { name: 'Set password' }))
  const dialog = await screen.findByRole('dialog', { name: 'Set a backup password' })
  expect(dialog).toHaveTextContent('Backups you already have stay readable without it')
  await user.type(within(dialog).getByLabelText('Password'), 'pw')
  await user.type(within(dialog).getByLabelText('Type it again'), 'pw')
  await user.click(within(dialog).getByRole('button', { name: 'Set password' }))
  await waitFor(() => expect(screen.getByRole('switch', { name: 'iCloud Drive' })).toBeChecked())
  await waitFor(() => expect(calls.at(-1)?.cmd).toBe('back_up'))
  const order = calls.map((c) => c.cmd).filter((c) => c !== 'backup_status' && /backup|back_up/.test(c))
  expect(order).toEqual(['set_backup_password', 'set_backup_places', 'back_up'])
})

test('no suggestion when there is a password already', async () => {
  mockBackend(status({ encrypt: true }))
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('switch', { name: 'iCloud Drive' }))
  await waitFor(() => expect(screen.getByRole('switch', { name: 'iCloud Drive' })).toBeChecked())
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Google Drive can be pointed at by hand, and any folder added and removed', async () => {
  const picks = ['/Users/me/Mi unidad', '/Volumes/USB', null]
  mockBackend(status({ encrypt: true }), { 'plugin:dialog|open': () => picks.shift() })
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('button', { name: 'Choose the folder' }))
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Google Drive' })).toBeChecked())
  await user.click(screen.getByRole('button', { name: 'Add another folder' }))
  const usb = await screen.findByRole('switch', { name: '/Volumes/USB' })
  await user.click(screen.getByRole('button', { name: 'Add another folder' })) // cancelled
  expect(screen.getAllByRole('switch')).toHaveLength(4)
  await user.click(usb)
  await waitFor(() => expect(screen.queryByRole('switch', { name: '/Volumes/USB' })).toBeNull())
})

test('a password is typed twice and cannot be recovered', async () => {
  const { called } = mockBackend()
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('button', { name: 'Set password' }))
  const dialog = await screen.findByRole('dialog', { name: 'Set a backup password' })
  expect(dialog).toHaveTextContent('cannot be recovered')
  await user.type(within(dialog).getByLabelText('Password'), 'correct horse')
  await user.type(within(dialog).getByLabelText('Type it again'), 'correct house')
  await user.click(within(dialog).getByRole('button', { name: 'Set password' }))
  expect(within(dialog).getByText('The two do not match')).toBeInTheDocument()
  expect(called('set_backup_password')).toHaveLength(0)

  await user.clear(within(dialog).getByLabelText('Type it again'))
  await user.type(within(dialog).getByLabelText('Type it again'), 'correct horse')
  await user.click(within(dialog).getByRole('button', { name: 'Set password' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(called('set_backup_password')[0].args).toEqual({ password: 'correct horse' })
  expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Turn off' }))
  expect(await screen.findByRole('button', { name: 'Set password' })).toBeInTheDocument()
})

test('the last place can be turned off, with a warning', async () => {
  mockBackend()
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('switch', { name: 'This Mac' }))
  expect(await screen.findByText(/Backups are off/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Back up now' })).toBeDisabled()
})

test('an automatic backup runs when today has none, wherever the app opens', async () => {
  const { called } = mockBackend(status({ last: { mac: lastRun({ savedAt: Date.now() - 86_400_000 * 2 }) } }))
  renderApp('/')
  await waitFor(() => expect(called('back_up')[0]?.args).toEqual({ trigger: 'auto' }))
})

test('no automatic backup when today has one', async () => {
  const { called } = mockBackend()
  renderApp('/')
  await waitFor(() => expect(called('backup_status').length).toBeGreaterThan(0))
  await new Promise((r) => setTimeout(r, 50))
  expect(called('back_up')).toHaveLength(0)
})

test('changes that missed their backup are backed up at the next start', async () => {
  const { called } = mockBackend(status({ changedAt: Date.now(), last: { mac: lastRun({ savedAt: Date.now() - 1000 }) } }))
  renderApp('/')
  await waitFor(() => expect(called('back_up')[0]?.args).toEqual({ trigger: 'auto' }))
})
