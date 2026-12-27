import { onlineManager } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createTestDb } from '@/db/testDb'
import { renderApp as open } from '@/test/renderApp'

const user = userEvent.setup()

afterEach(() => onlineManager.setOnline(true))

test('adds an age group and shows it', async () => {
  open('/settings/age_groups')
  await user.click(await screen.findByRole('button', { name: 'Add age group' }))
  await user.type(screen.getByLabelText('Name'), 'U10')
  await user.clear(screen.getByLabelText('Half length (minutes)'))
  await user.type(screen.getByLabelText('Half length (minutes)'), '25')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('cell', { name: 'U10' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a duplicate stays open with a message beside the field', async () => {
  open('/settings/age_groups')
  await user.click(await screen.findByRole('button', { name: 'Add age group' }))
  await user.type(screen.getByLabelText('Name'), 'u12')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Already in this list')).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('u12')
  expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Already in this list')
})

test('editing starts from the saved values', async () => {
  open('/settings/age_groups')
  await user.click(await screen.findByRole('button', { name: 'Edit U12' }))
  expect(screen.getByLabelText('Half length (minutes)')).toHaveValue('30')
  await user.type(screen.getByLabelText('Name'), ' Girls')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('cell', { name: 'U12 Girls' })).toBeInTheDocument()
  expect(screen.queryByRole('cell', { name: 'U12' })).toBeNull()
})

test('deleting something in use offers to archive it', async () => {
  const db = createTestDb()
  await db.batch([
    {
      sql: `INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, created_at, updated_at)
            SELECT '2026-09-12', 'America/New_York', id, 'A', 'B', 0, 0 FROM roles WHERE code = 'CR'`,
      params: [],
    },
  ])
  open('/settings/roles', db)
  await user.click(await screen.findByRole('button', { name: 'Delete Centre Referee' }))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(
    await screen.findByText('Used by 1 record, so it cannot be deleted. Archive it to hide it from new entries.'),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Archive' }))
  await waitFor(() => expect(screen.queryByRole('cell', { name: 'Centre Referee' })).toBeNull())
})

test('an archived row can be shown and restored', async () => {
  open('/settings/tags')
  await user.click(await screen.findByRole('button', { name: 'Archive Assessed' }))
  await waitFor(() => expect(screen.queryByRole('cell', { name: 'Assessed' })).toBeNull())
  await user.click(screen.getByLabelText('Show archived'))
  await user.click(await screen.findByRole('button', { name: 'Restore Assessed' }))
  expect(await screen.findByRole('button', { name: 'Archive Assessed' })).toBeInTheDocument()
})

test('a list with only archived rows does not look empty', async () => {
  const db = createTestDb()
  await db.batch([{ sql: 'UPDATE tags SET archived = 1', params: [] }])
  open('/settings/tags', db)
  expect(await screen.findByText('Everything in this list is archived.')).toBeInTheDocument()
})

test('a league shows its assigner by name, and still offers one that was archived', async () => {
  const db = createTestDb()
  await db.batch([
    { sql: "INSERT INTO assigners (name, archived) VALUES ('Pat', 1), ('Sam', 1), ('Lee', 0)", params: [] },
    { sql: "INSERT INTO leagues (name, default_assigner_id) VALUES ('NCYSA', 1)", params: [] },
  ])
  open('/settings/leagues', db)
  expect(await screen.findByRole('cell', { name: 'Pat' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Edit NCYSA' }))
  const options = [...(screen.getByLabelText('Usual assigner') as HTMLSelectElement).options].map((o) => o.text)
  expect(options).toEqual(['None', 'Lee', 'Pat (archived)'])
})

test('a failed write is shown, not swallowed', async () => {
  const db = createTestDb()
  open('/settings/tags', { ...db, batch: () => Promise.reject(new Error('statement 0: database is locked')) })
  await user.click(await screen.findByRole('button', { name: 'Add tag' }))
  await user.type(screen.getByLabelText('Name'), 'Derby')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('database is locked')
})

test('a list that cannot be read says so', async () => {
  open('/settings/tags', { ...createTestDb(), select: () => Promise.reject(new Error('disk I/O error')) })
  expect(await screen.findByRole('alert')).toHaveTextContent('disk I/O error')
})

test('works with no internet connection', async () => {
  onlineManager.setOnline(false)
  open('/settings/age_groups')
  await user.click(await screen.findByRole('button', { name: 'Add age group' }))
  await user.type(screen.getByLabelText('Name'), 'U10')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('cell', { name: 'U10' })).toBeInTheDocument()
})

test.each(['/settings', '/settings/nonsense'])('%s opens the first list', async (path) => {
  open(path)
  expect(await screen.findByRole('heading', { level: 2, name: 'Leagues' })).toBeInTheDocument()
})

test('after a failed save, the first field to fix has the focus', async () => {
  open('/settings/leagues')
  await user.click(await screen.findByRole('button', { name: 'Add league' }))
  await user.type(screen.getByLabelText('Days until paid'), 'x')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
})
