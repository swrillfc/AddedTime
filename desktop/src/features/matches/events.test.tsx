import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { listEvents, saveEvent } from '@/db/events'
import { saveMatch } from '@/db/matches'
import { setArchived } from '@/db/taxonomies'
import { createTestDb } from '@/db/testDb'
import { emptyEvent } from '@/domain/matches/events'
import { emptyMatch } from '@/domain/matches/match'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()

async function setup() {
  const db = createTestDb()
  await saveMatch(db, {
    ...emptyMatch('2026-09-12', 'America/New_York'),
    myRoleId: '1',
    ageGroupId: '5', // two 40 minute halves
    home: 'Lakeside',
    away: 'Ridgeview',
  })
  return db
}
const yellow = { ...emptyEvent('card'), period: '1H', minute: '38', side: 'home' as const, personNumber: '7', card: 'yellow' as const, codeId: '1' }

async function fillCard(minute: string, reason: string) {
  await user.click(await screen.findByRole('button', { name: 'Add card' }))
  const dialog = screen.getByRole('dialog')
  await user.type(within(dialog).getByLabelText('Minute'), minute)
  await user.selectOptions(within(dialog).getByLabelText('Team'), 'Lakeside')
  await user.type(within(dialog).getByLabelText('Number'), '7')
  await user.selectOptions(within(dialog).getByLabelText('Card'), 'Yellow')
  await user.selectOptions(within(dialog).getByLabelText('Reason'), await within(dialog).findByRole('option', { name: reason }))
  return dialog
}

test('a card is added; the period comes from the minute, and only reasons for its colour are offered', async () => {
  const db = await setup()
  renderApp('/matches/1', db)
  await user.click(await screen.findByRole('link', { name: 'Events' }))
  const dialog = await fillCard('40+2', 'UB: Unsporting behaviour')
  expect(within(dialog).getByLabelText('When')).toHaveDisplayValue('First half')
  expect(within(dialog).queryByRole('option', { name: /Serious foul play/ })).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))
  const row = (await screen.findByRole('cell', { name: '40+2' })).closest('tr')!
  expect(row).toHaveTextContent('Lakeside')
  expect(row).toHaveTextContent('#7')
  expect(row).toHaveTextContent('UB: Unsporting behaviour')
})

test.each([
  ['Record both cards', ['yellow', 'yellow', 'red']],
  ['Only the yellow', ['yellow', 'yellow']],
])('a second yellow offers the send-off: %s', async (choice, cards) => {
  const db = await setup()
  await saveEvent(db, 1, yellow)
  renderApp('/matches/1/events', db)
  const dialog = await fillCard('67', 'DT: Dissent by word or action')
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))
  const offer = await screen.findByRole('dialog', { name: 'Second caution for Lakeside #7' })
  expect(offer).toHaveTextContent('Also record the red card?')
  expect(await listEvents(db, 1)).toHaveLength(1)
  await user.click(within(offer).getByRole('button', { name: choice }))
  await waitFor(async () => expect((await listEvents(db, 1)).map((e) => e.card)).toEqual(cards))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('a red card without a write-up is pointed out, and can be opened from a link', async () => {
  const db = await setup()
  await saveEvent(db, 1, { ...yellow, card: 'red', codeId: '6' })
  renderApp('/matches/1/events?event=1', db)
  const dialog = await screen.findByRole('dialog', { name: 'Edit card' })
  expect(within(dialog).getByLabelText('Card')).toHaveDisplayValue('Red')
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(await screen.findByText('Needs a write-up')).toBeInTheDocument()
})

test('an archived reason still shows on an old card', async () => {
  const db = await setup()
  await saveEvent(db, 1, yellow)
  await setArchived(db, 'misconduct_codes', 1, true)
  renderApp('/matches/1/events', db)
  await user.click(await screen.findByRole('button', { name: /^Edit/ }))
  await waitFor(() => expect(screen.getByLabelText('Reason')).toHaveDisplayValue('UB: Unsporting behaviour (archived)'))
})

test('an event is deleted after asking', async () => {
  const db = await setup()
  await saveEvent(db, 1, yellow)
  renderApp('/matches/1/events', db)
  await user.click(await screen.findByRole('button', { name: /^Delete/ }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText(/No events yet/)).toBeInTheDocument()
})
