import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { manifest, mockBackend, status } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const picked = { 'plugin:dialog|open': () => '/b/Added Time 2026-12-20 auto.atbackup' }
const refusal = (kind: string, message: string) => () => Promise.reject({ kind, message, detail: null })

const pick = async () => {
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('button', { name: 'Import a backup' }))
}

test('shows what is inside before anything is replaced', async () => {
  const { called } = mockBackend(undefined, {
    ...picked,
    inspect_backup: () => manifest(),
    import_backup: () => null,
  })
  await pick()
  const dialog = await screen.findByRole('dialog', { name: 'Replace your data with this backup?' })
  await within(dialog).findByText('December 20, 2026 at 2:30 PM')
  expect(dialog).toHaveTextContent('42 matches')
  expect(dialog).toHaveTextContent('$3,150.00 received')
  expect(dialog).toHaveTextContent('you can undo this')
  expect(called('import_backup')).toHaveLength(0)
  await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }))
  await waitFor(() =>
    expect(called('import_backup')[0].args).toEqual({ path: picked['plugin:dialog|open'](), password: null }),
  )
  expect(dialog).toHaveTextContent('The app will restart')
})

test('cancelling the file picker opens nothing', async () => {
  mockBackend(undefined, { 'plugin:dialog|open': () => null })
  await pick()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('asks for the password only when needed, and again when wrong', async () => {
  const { called } = mockBackend(undefined, {
    ...picked,
    inspect_backup: ({ password }) =>
      password === 'right'
        ? manifest({ matches: 1 })
        : password
          ? refusal('wrongPassword', 'That password does not open this backup.')()
          : refusal('passwordNeeded', 'This backup has a password.')(),
    import_backup: () => null,
  })
  await pick()
  await user.type(await screen.findByLabelText('Password'), 'wrong{Enter}')
  expect(await screen.findByText('That password does not open this backup.')).toBeInTheDocument()
  await user.clear(screen.getByLabelText('Password'))
  await user.type(screen.getByLabelText('Password'), 'right{Enter}')
  expect(await screen.findByText('1 match')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Replace my data' }))
  await waitFor(() => expect(called('import_backup')[0].args.password).toBe('right'))
})

test('a damaged file says so and offers no Replace button', async () => {
  const message = 'This backup is damaged and cannot be imported. Try an older one.'
  mockBackend(undefined, { ...picked, inspect_backup: refusal('damaged', message) })
  await pick()
  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Replace my data' })).toBeNull()
})

test('a failed import says so and changes nothing', async () => {
  mockBackend(undefined, {
    ...picked,
    inspect_backup: () => manifest(),
    import_backup: refusal('io', 'No space left on device'),
  })
  await pick()
  await user.click(await screen.findByRole('button', { name: 'Replace my data' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Your data was not changed. No space left on device')
})

test('an import can be undone, naming what comes back', async () => {
  const { called } = mockBackend(status({ undo: { replacedAt: 1, matches: 57 } }), { undo_import: () => null })
  renderApp('/settings/backup')
  await user.click(await screen.findByRole('button', { name: 'Undo import' }))
  const dialog = await screen.findByRole('dialog', { name: 'Undo the last import?' })
  expect(dialog).toHaveTextContent('Brings back the 57 matches from before')
  expect(called('undo_import')).toHaveLength(0)
  await user.click(within(dialog).getByRole('button', { name: 'Undo import' }))
  await waitFor(() => expect(called('undo_import')).toHaveLength(1))
})

test('no undo is offered when nothing was imported', async () => {
  renderApp('/settings/backup')
  await screen.findByRole('button', { name: 'Import a backup' })
  expect(screen.queryByRole('button', { name: 'Undo import' })).toBeNull()
})
