import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getMatch, listMatches, saveMatch } from '@/db/matches'
import { createTestDb } from '@/db/testDb'
import type { Db } from '@/db/types'
import { emptyMatch, type MatchDraft } from '@/domain/matches/match'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()

async function seeded(): Promise<Db> {
  const db = createTestDb()
  await db.batch(
    [
      "INSERT INTO assigners (name) VALUES ('Pat Example'), ('Other Assigner')",
      "INSERT INTO leagues (name, default_assigner_id) VALUES ('Piedmont Youth League', 1)",
      "INSERT INTO venues (name) VALUES ('Example Park')",
      "INSERT INTO fields (venue_id, name, surface) VALUES (1, 'Field 3', 'turf')",
      "INSERT INTO officials (name, email) VALUES ('Jordan Example', 'j@example.com')",
    ].map((sql) => ({ sql, params: [] })),
  )
  return db
}
const add = (db: Db, over: Partial<MatchDraft> = {}) =>
  saveMatch(db, { ...emptyMatch('2026-09-12', 'America/New_York'), myRoleId: '1', home: 'Lakeside', away: 'Ridgeview', ...over })

test('an empty app invites the first match', async () => {
  renderApp('/matches')
  expect(await screen.findByText(/Log your first match/)).toBeInTheDocument()
})

test('a match can be entered with the keyboard alone', async () => {
  const db = await seeded()
  renderApp('/matches/new', db)
  const date = await screen.findByLabelText('Date')
  await waitFor(() => expect(date).toHaveFocus())
  const go = async (label: string) => {
    for (let i = 0; document.activeElement !== screen.getByLabelText(label); i++) {
      if (i > 60) throw new Error(`could not reach ${label}`)
      await user.tab()
    }
  }
  await go('Kickoff')
  await user.keyboard('14:30')
  await go('Home team')
  await user.keyboard('Lakeside United')
  await go('Away team')
  await user.keyboard('Ridgeview FC')
  await go('Your role')
  await user.selectOptions(document.activeElement!, 'Center Referee')
  await user.keyboard('{Enter}')
  await go('Notes')
  await user.tab()
  expect(document.activeElement).toHaveTextContent('Save')
  await user.keyboard('{Enter}')
  await waitFor(async () => expect((await listMatches(db))[0]?.home).toBe('Lakeside United'))
})

test('league and field fill in what they know, unless you chose already', async () => {
  const db = await seeded()
  renderApp('/matches/new', db)
  await screen.findByRole('option', { name: 'Piedmont Youth League' })
  await user.selectOptions(screen.getByLabelText('League'), 'Piedmont Youth League')
  expect(screen.getByLabelText('Assigner')).toHaveDisplayValue('Pat Example')
  await user.selectOptions(screen.getByLabelText('Assigner'), 'Other Assigner')
  await user.selectOptions(screen.getByLabelText('League'), 'None')
  await user.selectOptions(screen.getByLabelText('League'), 'Piedmont Youth League')
  expect(screen.getByLabelText('Assigner')).toHaveDisplayValue('Other Assigner')
  await user.selectOptions(screen.getByLabelText('Field'), 'Example Park, Field 3')
  expect(screen.getByLabelText('Surface')).toHaveDisplayValue('Turf')
})

test('a full time score marks the match completed, and a known official brings their email', async () => {
  const db = await seeded()
  renderApp('/matches/new', db)
  const role = await screen.findByLabelText('Your role')
  await within(role).findByRole('option', { name: 'Center Referee' })
  await user.selectOptions(role, 'Center Referee')
  await user.type(screen.getByLabelText('Home team'), 'A')
  await user.type(screen.getByLabelText('Away team'), 'B')
  // The usual crew is laid out, waiting for names.
  expect(screen.getByLabelText('Crew 1 role')).toHaveDisplayValue('Assistant Referee 1')
  await user.type(screen.getByLabelText('Crew 1 name'), 'jordan example')
  expect(screen.getByLabelText('Crew 1 email')).toHaveValue('j@example.com')
  await user.type(screen.getByLabelText('Full time, home'), '2')
  await user.type(screen.getByLabelText('Full time, away'), '1')
  expect(screen.getByLabelText('Status')).toHaveDisplayValue('Completed')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect(await getMatch(db, 1)).toMatchObject({ status: 'completed', crew: [{ officialId: 1 }] }))
  expect(await screen.findByRole('heading', { level: 1, name: 'A vs. B' })).toBeInTheDocument()
})

test('"Save and add another" keeps the day, league, field and crew', async () => {
  const db = await seeded()
  renderApp('/matches/new', db)
  await screen.findByRole('option', { name: 'Piedmont Youth League' })
  await user.clear(screen.getByLabelText('Date'))
  await user.type(screen.getByLabelText('Date'), '2026-09-12')
  await user.selectOptions(screen.getByLabelText('League'), 'Piedmont Youth League')
  await user.selectOptions(screen.getByLabelText('Field'), 'Example Park, Field 3')
  await user.selectOptions(screen.getByLabelText('Your role'), 'Center Referee')
  await user.type(screen.getByLabelText('Crew 1 name'), 'Jordan Example')
  await user.type(screen.getByLabelText('Home team'), 'A')
  await user.type(screen.getByLabelText('Away team'), 'B')
  await user.click(screen.getByRole('button', { name: 'Save and add another' }))
  expect(await screen.findByText('Saved A vs. B.')).toBeInTheDocument()
  expect(screen.getByLabelText('Home team')).toHaveValue('')
  expect(screen.getByLabelText('Date')).toHaveValue('2026-09-12')
  expect(screen.getByLabelText('League')).toHaveDisplayValue('Piedmont Youth League')
  expect(screen.getByLabelText('Field')).toHaveDisplayValue('Example Park, Field 3')
  expect(screen.getByLabelText('Crew 1 name')).toHaveValue('Jordan Example')
  expect(await listMatches(db)).toHaveLength(1)
})

test('what was typed is still there after looking at another page', async () => {
  renderApp('/matches/new', await seeded())
  await user.type(await screen.findByLabelText('Home team'), 'Half typed')
  await user.click(screen.getByRole('link', { name: 'Finances & Taxes' }))
  await user.click(screen.getByRole('link', { name: 'Matches & Reports' }))
  await user.click(await screen.findByRole('link', { name: 'Add match' }))
  expect(await screen.findByLabelText('Home team')).toHaveValue('Half typed')
  await user.click(screen.getByRole('button', { name: 'Clear' }))
  expect(screen.getByLabelText('Home team')).toHaveValue('')
})

test('a new venue can be added on the way, and is chosen', async () => {
  renderApp('/matches/new', await seeded())
  await user.click(await screen.findByRole('button', { name: 'Add venue' }))
  await user.type(within(screen.getByRole('dialog')).getByLabelText('Name'), 'New Park')
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByLabelText('Field')).toHaveDisplayValue('New Park, Main'))
})

test('a double booking is pointed out after saving', async () => {
  const db = await seeded()
  await add(db, { time: '14:30', fieldId: '1' })
  await add(db, { time: '14:30', fieldId: '1' })
  renderApp('/matches/2', db)
  expect(await screen.findByText('Another match has the same date, time and field.')).toBeInTheDocument()
})

test('the list links to a match, whose date shows as MM/DD/YYYY', async () => {
  const db = await seeded()
  await add(db, { time: '14:30', score: { ...emptyMatch('', '').score, ft: { home: '2', away: '1' } } })
  renderApp('/matches', db)
  const link = await screen.findByRole('link', { name: 'Lakeside vs. Ridgeview' })
  const row = link.closest('tr')!
  expect(row).toHaveTextContent('09/12/2026')
  expect(row).toHaveTextContent('2:30 PM')
  expect(row).toHaveTextContent('2 : 1')
  await user.click(link)
  expect(await screen.findByLabelText('Home team')).toHaveValue('Lakeside')
})

test('deleting says what goes with the match', async () => {
  const db = await seeded()
  await add(db)
  await db.batch([
    { sql: "INSERT INTO match_events (match_id, type, created_at) VALUES (1,'injury',0), (1,'injury',0), (1,'injury',0)", params: [] },
    { sql: "INSERT INTO match_reports (match_id, definition_snapshot, updated_at) VALUES (1, '{}', 0)", params: [] },
  ])
  renderApp('/matches/1', db)
  await user.click(await screen.findByRole('button', { name: 'Delete match' }))
  const dialog = screen.getByRole('dialog')
  expect(await within(dialog).findByText(/This also deletes 3 events and 1 report\./)).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText(/Log your first match/)).toBeInTheDocument()
})

test('a match with fees is not deleted, and says why', async () => {
  const db = await seeded()
  await add(db)
  await db.batch([{ sql: 'INSERT INTO fees (match_id, amount_cents) VALUES (1, 6000)', params: [] }])
  renderApp('/matches/1', db)
  await user.click(await screen.findByRole('button', { name: 'Delete match' }))
  expect(await screen.findByText(/It has 1 fee, so it cannot be deleted/)).toBeInTheDocument()
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Delete' })).toBeNull()
})
