import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useFilter } from '@/app/filterStore'
import { createTestDb } from '@/db/testDb'
import { NO_FILTER } from '@/domain/filters'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
beforeEach(() => useFilter.setState({ filter: NO_FILTER }))

async function season() {
  const db = createTestDb()
  await db.batch([
    { sql: "INSERT INTO leagues (name) VALUES ('Cup'), ('Youth')", params: [] },
    ...Array.from({ length: 40 }, (_, i) => ({
      sql: `INSERT INTO matches (match_date, timezone, my_role_id, league_id, home_team, away_team, status, ft_home, ft_away, created_at, updated_at)
            VALUES (date('2025-01-01', ?), 'UTC', 1, ?, 'Reds', 'Away', 'completed', 1, 1, 0, 0)`,
      params: [`+${i * 3} days`, i < 15 ? 1 : 2],
    })),
    {
      sql: "INSERT INTO match_events (match_id, type, card, side, minute, created_at) SELECT m.id, 'card', 'yellow', 'home', 80, 0 FROM matches m, (VALUES (1), (2), (3), (4)) WHERE m.league_id = 1",
      params: [],
    },
    {
      sql: "INSERT INTO matches (match_date, timezone, my_role_id, home_team, away_team, created_at, updated_at) VALUES ('2099-01-01', 'UTC', 1, 'Reds', 'New', 0, 0)",
      params: [],
    },
  ])
  return db
}

test('it says what stands out, compares groups, and knows the teams ahead', async () => {
  renderApp('/insights', await season())
  const out = await screen.findByRole('region', { name: 'What stands out' })
  expect(out).toHaveTextContent('Matches in Cup average 4.0 yellow cards, against 0.0 in your others.')
  expect(out).toHaveTextContent('100% of your cards come in the second half, last third')
  const compare = screen.getByRole('region', { name: 'Compare your matches' })
  expect(within(compare).getByRole('row', { name: 'Cup 15 4.0 0.00 2.0' })).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Compare by'), 'Role')
  expect(within(compare).getByRole('row', { name: /^Centre Referee 40/ })).toBeInTheDocument()
  const ahead = await screen.findByRole('region', { name: 'Teams you will see again' })
  expect(within(ahead).getByRole('row', { name: /Reds 40 .* 60 0$/ })).toBeInTheDocument()
})

test('the filter applies, and too little to go on says so', async () => {
  renderApp('/insights', await season())
  await screen.findByText(/Matches in Cup average/)
  useFilter.getState().change({ leagueIds: [2] })
  expect(await screen.findByText(/^Nothing yet/)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'When cards were shown' })).toBeNull()
  useFilter.getState().change({ search: 'nobody' })
  expect(await screen.findByText('No matches fit these filters.')).toBeInTheDocument()
})

test('an empty app invites the first match', async () => {
  renderApp('/insights')
  await waitFor(() => expect(screen.getByText(/Log your first match/)).toBeInTheDocument())
})

const askIt = async (question: string) => {
  await user.type(await screen.findByRole('textbox', { name: 'Ask about your matches' }), question)
  await user.click(screen.getByRole('button', { name: 'Ask' }))
}

test('a question is read by the model and counted by the app', async () => {
  const { called } = mockBackend(undefined, {
    model_state: () => 'ready',
    ask_model: () => ({ measure: 'yellow cards', breakdown: 'League', team: 'none' }),
  })
  renderApp('/insights', await season())
  await askIt('Which league gets the most cautions?')
  expect(await screen.findByText('60 yellow cards in 40 matches, 1.5 a match')).toBeInTheDocument()
  expect(screen.getByRole('row', { name: 'Cup 15 60 4.0' })).toBeInTheDocument()
  expect(called('ask_model')[0].args).toMatchObject({ question: 'Which league gets the most cautions?' })
})

test('a question it cannot count, and a model that fails, say so', async () => {
  const reply = vi.fn().mockReturnValueOnce({ measure: 'something else' }).mockRejectedValueOnce('It took too long.')
  mockBackend(undefined, { model_state: () => 'ready', ask_model: reply })
  renderApp('/insights', await season())
  await askIt('Am I any good?')
  expect(await screen.findByText(/not something the app can count/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The question could not be read. It took too long.')
})

test.each([
  ['off', /turn on Apple Intelligence in System Settings/],
  ['old_system', /needs macOS 26/],
])('a Mac that is not ready says what to do: %s', async (state, text) => {
  mockBackend(undefined, { model_state: () => state })
  renderApp('/insights', await season())
  expect(await screen.findByText(text)).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Ask about your matches' })).toBeNull()
})
