import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { importBackup, undoImport } from '@/backup/api'
import { saveMatch } from '@/db/matches'
import { deleteRow } from '@/db/taxonomies'
import { createTestDb } from '@/db/testDb'
import { NO_FILTER } from '@/domain/filters'
import { emptyMatch, type MatchDraft } from '@/domain/matches/match'
import { mockBackend, status } from '@/test/backend'
import { renderApp } from '@/test/renderApp'
import { useFilter } from './filterStore'

const user = userEvent.setup()
beforeEach(() => {
  localStorage.clear()
  useFilter.setState({ filter: NO_FILTER })
})

async function setup() {
  const db = createTestDb()
  await db.batch([
    { sql: "INSERT INTO leagues (name) VALUES ('Piedmont'), ('Unused')", params: [] },
    { sql: "INSERT INTO seasons (name, starts_on, ends_on) VALUES ('Fall 2025', '2025-08-01', '2025-11-30')", params: [] },
  ])
  const add = (over: Partial<MatchDraft>) =>
    saveMatch(db, { ...emptyMatch('2026-04-01', 'UTC'), status: 'completed', myRoleId: '1', away: 'Away', ...over })
  await add({ home: 'Spring', leagueId: '1' })
  await add({ home: 'Fall', date: '2025-09-01' })
  return db
}
const rows = () => screen.queryAllByRole('link', { name: / vs\. / }).map((l) => l.textContent)
const choose = async (filter: string, option: string) => {
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${filter}`) }))
  await user.click(await screen.findByRole('checkbox', { name: option }))
  await user.keyboard('{Escape}')
}

test('filtering the list, seeing nothing, and clearing', async () => {
  renderApp('/matches', await setup())
  await waitFor(() => expect(rows()).toHaveLength(2))
  await choose('League', 'Piedmont')
  await waitFor(() => expect(rows()).toEqual(['Spring vs. Away']))
  expect(screen.getByRole('button', { name: 'League: Piedmont' })).toBeInTheDocument()
  expect(screen.getByText('1 match')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Dates'), 'Fall 2025')
  expect(await screen.findByText('No matches fit these filters.')).toBeInTheDocument()
  await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
  await waitFor(() => expect(rows()).toHaveLength(2))
})

test('the same filter applies on the dashboard, and to years', async () => {
  renderApp('/', await setup())
  expect(await screen.findByText('2 matches worked')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Dates'), '2025')
  expect(await screen.findByText('1 match worked')).toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Matches & Reports' }))
  await waitFor(() => expect(rows()).toEqual(['Fall vs. Away']))
})

test('own dates and search', async () => {
  renderApp('/matches', await setup())
  await user.selectOptions(await screen.findByLabelText('Dates'), 'Choose dates')
  await user.type(screen.getByLabelText('From'), '2026-01-01')
  await waitFor(() => expect(rows()).toEqual(['Spring vs. Away']))
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  await user.type(screen.getByLabelText('Search'), 'fal')
  await waitFor(() => expect(rows()).toEqual(['Fall vs. Away']))
})

test('the choice survives a restart, without choices that no longer exist', async () => {
  const db = await setup()
  useFilter.getState().change({ leagueIds: [1, 2] })
  expect(localStorage.getItem('match-filter')).toContain('[1,2]')
  await deleteRow(db, 'leagues', 2)
  useFilter.setState({ filter: NO_FILTER }, false)
  localStorage.setItem('match-filter', JSON.stringify({ state: { filter: { leagueIds: [1, 2], unknown: 1 } }, version: 0 }))
  await useFilter.persist.rehydrate()
  expect(useFilter.getState().filter).toEqual({ ...NO_FILTER, leagueIds: [1, 2] })
  renderApp('/matches', db)
  await waitFor(() => expect(useFilter.getState().filter.leagueIds).toEqual([1]))
  expect(await screen.findByRole('button', { name: 'League: Piedmont' })).toBeInTheDocument()
})

test('an empty app invites the first match, whatever the filter', async () => {
  useFilter.getState().change({ search: 'x' })
  renderApp('/')
  expect(await screen.findByText(/Log your first match/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Search')).toBeNull()
})

test('the dashboard lists what needs doing', async () => {
  const db = await setup()
  await saveMatch(db, { ...emptyMatch('2099-01-01', 'UTC'), myRoleId: '1', home: 'Future', away: 'Away' })
  renderApp('/', db)
  const next = await screen.findByRole('region', { name: 'Next assignments' })
  expect(within(next).getByRole('link', { name: 'Future vs. Away' })).toHaveAttribute('href', '/matches/3')
  const reports = screen.getByRole('region', { name: 'Reports to finish' })
  expect(within(reports).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/matches/2/report', '/matches/1/report'])
})

test('importing or undoing an import clears the filter, whose choices belong to the old data', async () => {
  mockBackend(status(), { import_backup: () => null, undo_import: () => null })
  for (const replace of [() => importBackup('/x.atbackup'), undoImport]) {
    useFilter.getState().change({ leagueIds: [1] })
    await replace()
    expect(useFilter.getState().filter).toEqual(NO_FILTER)
  }
})

test('a long list starts with the newest 200, and says how many there are', async () => {
  const db = createTestDb()
  await db.batch(
    Array.from({ length: 203 }, (_, i) => ({
      sql: `INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, status, created_at, updated_at)
            VALUES (date('2020-01-01', ?), 'UTC', 1, ?, 'Away', 'completed', 0, 0)`,
      params: [`+${i} days`, `Team ${i}`],
    })),
  )
  renderApp('/matches', db)
  await waitFor(() => expect(rows()).toHaveLength(200))
  expect(rows()[0]).toBe('Team 202 vs. Away')
  await user.click(screen.getByRole('button', { name: 'Show all 203 matches' }))
  expect(rows()).toHaveLength(203)
  expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
})
