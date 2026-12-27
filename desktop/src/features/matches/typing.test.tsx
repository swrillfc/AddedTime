import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { listEvents, saveEvent } from '@/db/events'
import { getMatch, saveMatch } from '@/db/matches'
import { getReport, saveReport, startReport } from '@/db/reports'
import { finalise, listVersions } from '@/db/reportVersions'
import { getReferee, saveReferee } from '@/db/settings'
import { saveTemplate } from '@/db/templates'
import { createTestDb } from '@/db/testDb'
import type { Db } from '@/db/types'
import { NO_FILTER } from '@/domain/filters'
import { useFilter } from '@/app/filterStore'
import { emptyEvent } from '@/domain/matches/events'
import { emptyMatch, type MatchDraft, validateMatch } from '@/domain/matches/match'
import { renderText } from '@/domain/reports/render'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const empty = emptyMatch('2026-09-12', 'America/New_York')
const SCORE = { ...empty.score, ft: { home: '2', away: '1' } }
const add = (db: Db, over: Partial<MatchDraft> = {}) =>
  saveMatch(db, { ...empty, time: '14:30', status: 'completed', leagueId: '1', fieldId: '1', myRoleId: '1', home: 'Lakeside', away: 'Ridgeview', score: SCORE, ...over })

async function setup() {
  const db = createTestDb()
  await db.batch(
    [
      "INSERT INTO leagues (name) VALUES ('Piedmont')",
      "INSERT INTO venues (name) VALUES ('Example Park')",
      "INSERT INTO fields (venue_id, name) VALUES (1, 'Field 3')",
      "INSERT INTO officials (name, email) VALUES ('Jordan Example', 'old@example.com')",
    ].map((sql) => ({ sql, params: [] })),
  )
  await saveReferee(db, { ...(await getReferee(db)), name: 'Alex Sample' })
  return db
}
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const tab = async (name: string) => user.click(await screen.findByRole('link', { name }))
const retype = async (label: string, text: string) => {
  const box = await screen.findByLabelText(label)
  await user.clear(box)
  if (text) await user.type(box, text)
}
const crew = [{ name: 'Jordan Example', email: 'old@example.com', roleId: '2' }]
const jordan = async (db: Db) => (await db.select<{ email: string | null }>('SELECT email FROM officials WHERE id = 1'))[0].email

test('a report cannot be made final while the match has unsaved details', async () => {
  const db = await setup()
  await add(db)
  await startReport(db, 1)
  renderApp('/matches/1', db)
  await retype('Full time, away', '2')
  await tab('Report')
  expect(await screen.findByText(/changes to the details that are not saved/)).toBeInTheDocument()
  expect(await button('Mark final')).toBeDisabled()
  await tab('Go to Details')
  await user.click(await button('Save changes'))
  await screen.findByText('Saved.')
  await tab('Report')
  await user.click(await button('Mark final'))
  await screen.findByText('Final, version 1.0')
  expect((await listVersions(db, 1))[0].content.facts.score.ft).toEqual({ home: 2, away: 2 })
})

test('an email corrected on one match is not undone by saving another', async () => {
  const db = await setup()
  await add(db, { crew })
  await add(db, { crew, home: 'Second' })
  renderApp('/matches/1', db)
  await retype('Weather', 'Clear') // unsaved, with the old address on screen
  await tab('Matches & Reports')
  await user.click(await screen.findByRole('link', { name: /Second/ }))
  await retype('Crew 1 email', 'new@example.com')
  await user.click(await button('Save changes'))
  await screen.findByText('Saved.')
  await tab('Matches & Reports')
  await user.click(await screen.findByRole('link', { name: /Lakeside/ }))
  await user.click(await button('Save changes'))
  await screen.findByText('Saved.')
  expect(await jordan(db)).toBe('new@example.com')
  await waitFor(() => expect(screen.getByLabelText('Crew 1 email')).toHaveValue('new@example.com'))
})

test('a crew email can be cleared, and a blank one never clears the next person', async () => {
  const db = await setup()
  await add(db, { crew })
  renderApp('/matches/1', db)
  await retype('Crew 1 email', '')
  await user.click(await button('Save changes'))
  await screen.findByText('Saved.')
  expect(await jordan(db)).toBeNull()

  await db.batch([{ sql: "INSERT INTO officials (name, email) VALUES ('Casey', 'casey@example.com')", params: [] }])
  await saveMatch(db, { ...(await getMatch(db, 1))!, crew: [{ name: 'Casey', email: '', roleId: '2' }] }, 1)
  expect((await db.select<{ email: string }>("SELECT email FROM officials WHERE name = 'Casey'"))[0].email).toBe('casey@example.com')
})

test('what is typed while a save is running is kept', async () => {
  const real = await setup()
  await add(real)
  let release = () => {}
  const gate = new Promise<void>((r) => (release = r))
  let held = false
  const db: Db = {
    ...real,
    batch: async (s) => {
      if (held) await gate
      return real.batch(s)
    },
  }
  renderApp('/matches/1', db)
  await retype('Weather', 'Clear')
  held = true
  await user.click(await button('Save changes'))
  await user.type(screen.getByLabelText('Weather'), ', windy')
  release()
  await waitFor(async () => expect((await getMatch(real, 1))?.weather).toBe('Clear'))
  await waitFor(async () => expect(await button('Save changes')).toBeEnabled())
  expect(screen.getByLabelText('Weather')).toHaveValue('Clear, windy')
})

test('why it stopped goes away once the match did not stop', () => {
  const stopped = { ...empty, myRoleId: '1', home: 'A', away: 'B', stoppageReason: 'Lightning', stoppedMinute: 'x' }
  expect(validateMatch({ ...stopped, status: 'completed' })).toMatchObject({
    ok: true,
    values: { stoppage_reason: null, stopped_minute: null },
  })
  expect(validateMatch({ ...stopped, status: 'abandoned' })).toMatchObject({ ok: false, errors: { stoppedMinute: expect.any(String) } })
})

test('Escape does not throw away a write-up', async () => {
  const db = await setup()
  await add(db)
  renderApp('/matches/1/events', db)
  await user.click(await button('Add incident'))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull() // nothing typed yet
  await user.click(await button('Add incident'))
  await user.type(screen.getByLabelText('What happened'), 'A long story')
  await user.keyboard('{Escape}')
  expect(screen.getByLabelText('What happened')).toHaveValue('A long story')
})

test('changing the minute of a card moves it to the right half, unless the half was chosen', async () => {
  const db = await setup()
  await add(db, { halfMinutes: '40' })
  const card = { ...emptyEvent('card'), side: 'home' as const, personNumber: '7', card: 'yellow' as const, codeId: '1', minute: '38' }
  await saveEvent(db, 1, { ...card, period: '1H' })
  await saveEvent(db, 1, { ...card, personNumber: '8', period: 'HT' })
  renderApp('/matches/1/events', db)
  for (const [i, period] of [[0, '2H'], [1, 'HT']] as const) {
    const id = i + 1
    const row = (await screen.findByText(`#${7 + i}`)).closest('tr')!
    await user.click(within(row).getByRole('button', { name: /^Edit/ }))
    await retype('Minute', '67')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await listEvents(db, 1)).find((e) => e.id === id)).toMatchObject({ minute: 67, period }))
  }
})

test('the send-off for a second caution uses the code marked for it, whatever it is called', async () => {
  const db = await setup()
  await add(db)
  await db.batch([{ sql: "UPDATE misconduct_codes SET code = 'S7' WHERE is_second_caution = 1", params: [] }])
  const card = { ...emptyEvent('card'), period: '1H', side: 'home' as const, personNumber: '7', card: 'yellow' as const, codeId: '1' }
  await saveEvent(db, 1, card)
  await saveEvent(db, 1, card, undefined, { secondCautionOf: 1 })
  expect((await listEvents(db, 1)).find((e) => e.card === 'red')?.code).toBe('S7')
  await db.batch([
    { sql: 'DELETE FROM match_events WHERE id > 1', params: [] },
    { sql: 'UPDATE misconduct_codes SET is_second_caution = 0', params: [] },
  ])
  await expect(saveEvent(db, 1, card, undefined, { secondCautionOf: 1 })).rejects.toThrow('No red card code is marked as the second caution')
  expect(await listEvents(db, 1)).toHaveLength(1)
})

test('switching template asks before leaving out an answer', async () => {
  const db = await setup()
  await add(db)
  await saveReport(db, await startReport(db, 1), { comments: 'A long comment' })
  const definition = { requires: [], sections: [{ id: 's', title: 'Check', fields: [{ id: 'q1', label: 'Nets', kind: 'text' as const, required: false }] }] }
  await saveTemplate(db, { name: 'Piedmont', leagueId: '1', ageGroupId: '', definition: { ...(await getReport(db, 1))!.content.definition, ...definition } })
  renderApp('/matches/1/report', db)
  await user.click(await button('Use “Piedmont”'))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('Comments')
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Comments')).toHaveValue('A long comment')
  await user.click(await button('Use “Piedmont”'))
  await user.click(await button('Switch template'))
  expect(await screen.findByLabelText('Nets')).toBeInTheDocument()
})

test('Copy text says when it leaves out newer changes', async () => {
  const db = await setup()
  await add(db)
  await finalise(db, await startReport(db, 1))
  await saveReport(db, 1, { comments: 'Newer' })
  renderApp('/matches/1/report', db)
  await user.click(await button('Copy text'))
  expect(await screen.findByText('Copied version 1.0, without your 1 newer change.')).toBeInTheDocument()
  expect(await navigator.clipboard.readText()).toBe(renderText((await listVersions(db, 1))[0].content))
})

test('answers typed while the page is reading again are still there on return', async () => {
  const real = await setup()
  await add(real)
  await startReport(real, 1)
  let release = () => {}
  let gate: Promise<void> | null = null
  const db: Db = {
    ...real,
    select: async (sql, params) => {
      const rows = await real.select<never>(sql, params)
      if (gate && sql.includes('FROM match_reports WHERE match_id')) await gate
      return rows
    },
  }
  renderApp('/matches/1/report', db)
  await user.type(await screen.findByLabelText('Comments'), 'Old')
  gate = new Promise((r) => (release = r))
  await waitFor(async () => expect((await getReport(real, 1))?.content.values.comments).toBe('Old'))
  await user.type(screen.getByLabelText('Comments'), ' and new')
  await tab('Details')
  release()
  gate = null
  await screen.findByLabelText('Home team')
  await tab('Report')
  expect(await screen.findByLabelText('Comments')).toHaveValue('Old and new')
})

test('the dashboard shows a played match that still needs its result, and says when a filter narrows it', async () => {
  localStorage.clear()
  useFilter.setState({ filter: NO_FILTER })
  const db = await setup()
  await add(db, { date: '2025-09-06', status: 'scheduled', home: 'Forgotten' })
  await add(db, { date: '2025-09-07', home: 'Done' })
  await finalise(db, await startReport(db, 2))
  await add(db, { date: '2099-01-01', status: 'scheduled', home: 'Future' })
  renderApp('/', db)
  const part = await screen.findByRole('region', { name: 'Needs a result' })
  expect(within(part).getByRole('link', { name: 'Forgotten vs. Ridgeview' })).toHaveAttribute('href', '/matches/1')
  await user.selectOptions(screen.getByLabelText('Dates'), '2025')
  expect(await screen.findByText('Nothing scheduled that fits these filters.')).toBeInTheDocument()
  expect(screen.getByText('No unfinished reports that fit these filters.')).toBeInTheDocument()
  expect(screen.queryByText('Nothing scheduled.')).toBeNull()
})
