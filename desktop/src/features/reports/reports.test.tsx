import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteEvent, saveEvent } from '@/db/events'
import { saveMatch } from '@/db/matches'
import { getReport, saveReport, startReport } from '@/db/reports'
import { finalise, listVersions } from '@/db/reportVersions'
import { saveReferee } from '@/db/settings'
import { listTemplates } from '@/db/templates'
import { createTestDb } from '@/db/testDb'
import type { Db } from '@/db/types'
import { emptyEvent } from '@/domain/matches/events'
import { emptyMatch } from '@/domain/matches/match'
import { renderText } from '@/domain/reports/render'
import { mockBackend, status } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()

async function setup({ named = true, time = '14:30' } = {}): Promise<Db> {
  const db = createTestDb()
  const run = (sql: string) => db.batch([{ sql, params: [] }])
  await run("INSERT INTO leagues (name, report_email) VALUES ('Piedmont', 'reports@example.com')")
  await run("INSERT INTO venues (name) VALUES ('Example Park')")
  await run("INSERT INTO fields (venue_id, name) VALUES (1, 'Field 3')")
  if (named) await saveReferee(db, { name: 'Alex Sample', email: '' })
  const empty = emptyMatch('2026-09-12', 'America/New_York')
  const score = { ...empty.score, ft: { home: '2', away: '1' } }
  await saveMatch(db, { ...empty, time, status: 'completed', leagueId: '1', fieldId: '1', myRoleId: '1', home: 'Lakeside', away: 'Ridgeview', score })
  return db
}
const card = { ...emptyEvent('card'), period: '1H', minute: '38', side: 'home' as const, personNumber: '4', personName: 'Taylor' }
const yellow = { ...card, card: 'yellow' as const, codeId: '1' }

async function issued() {
  const db = await setup()
  await saveEvent(db, 1, yellow)
  await finalise(db, await startReport(db, 1))
  return db
}
const click = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))

test('typing saves the draft, and it is there after leaving and returning', async () => {
  const db = await setup()
  renderApp('/matches/1/report', db)
  await click('Start report')
  await user.type(await screen.findByLabelText('Comments'), 'All good')
  expect(screen.getByTestId('report-text')).toHaveTextContent('Comments All good')
  await waitFor(async () => expect((await getReport(db, 1))?.content.values).toEqual({ comments: 'All good' }))
  await user.type(screen.getByLabelText('Comments'), '!')
  await user.click(screen.getByRole('link', { name: 'Details' }))
  await user.click(await screen.findByRole('link', { name: 'Report' }))
  expect(await screen.findByLabelText('Comments')).toHaveValue('All good!')
})

test('"Mark final" waits for what is missing, which links to where it is fixed', async () => {
  const db = await setup({ time: '' })
  await saveEvent(db, 1, { ...card, card: 'red', codeId: '6' })
  await startReport(db, 1)
  renderApp('/matches/1/report', db)
  expect(await screen.findByRole('button', { name: 'Mark final' })).toBeDisabled()
  expect(screen.getByText('2 things are missing')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Add the kickoff time' })).toHaveAttribute('href', '/matches/1')
  await user.click(screen.getByRole('link', { name: 'Red card for Lakeside #4 needs a narrative' }))
  expect(await screen.findByRole('dialog', { name: 'Edit card' })).toBeInTheDocument()
})

test('your name is asked for once, on the way to the first final', async () => {
  const db = await setup({ named: false })
  await startReport(db, 1)
  renderApp('/matches/1/report', db)
  await click('Add your name')
  await user.type(within(screen.getByRole('dialog')).getByLabelText('Your name'), 'Alex Sample')
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Mark final' })).toBeEnabled())
  await click('Mark final')
  expect(await screen.findByText('Final, version 1.0')).toBeInTheDocument()
})

test('a change after 1.0 shows as pending, in the list too, until a corrected version is issued', async () => {
  const db = await issued()
  await saveEvent(db, 1, { ...yellow, codeId: '2' }, 1)
  renderApp('/matches', db)
  expect(await screen.findByText('Corrections not issued')).toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Lakeside vs. Ridgeview' }))
  await user.click(await screen.findByRole('link', { name: 'Report' }))
  expect(await screen.findByText('1 change since version 1.0')).toBeInTheDocument()
  expect(screen.getByRole('cell', { name: 'Caution, Lakeside #4, minute 38' })).toBeInTheDocument()

  await click('Issue corrected version')
  const dialog = screen.getByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Issue version 1.1' }))
  expect(await within(dialog).findByText('Say why this version was issued')).toBeInTheDocument()
  await user.type(within(dialog).getByLabelText('Reason'), 'Wrong code')
  await user.click(within(dialog).getByRole('button', { name: 'Issue version 1.1' }))
  expect(await screen.findByText('Final, version 1.1')).toBeInTheDocument()
  expect(screen.queryByText(/since version/)).toBeNull()
  const log = screen.getByRole('list', { name: 'Changelog' })
  const [newest, first] = within(log).getAllByRole('listitem')
  expect(newest).toHaveTextContent(/1\.1.*Wrong code.*UB: Unsporting behaviour.*DT: Dissent/)
  expect(first).toHaveTextContent(/1\.0.*First final report/)
})

test('an email draft can be edited first, warns about newer changes, and is logged as opened, never as sent', async () => {
  const db = await issued()
  await deleteEvent(db, 1)
  const backend = mockBackend(status(), { draft_report_email: () => 'opened' })
  renderApp('/matches/1/report', db)
  await click('Email report')
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('This sends version 1.0, without your 1 newer change.')
  const to = within(dialog).getByLabelText('To')
  await waitFor(() => expect(to).toHaveValue('reports@example.com'))
  await user.clear(to)
  await user.type(to, 'not an address')
  await user.click(within(dialog).getByRole('button', { name: 'Open email draft' }))
  expect(await within(dialog).findByText(/^Not an email address/)).toBeInTheDocument()
  await user.clear(to)
  await user.type(to, 'a@example.com, b@example.com')
  await user.type(within(dialog).getByLabelText('Subject'), '!')
  await user.click(within(dialog).getByRole('button', { name: 'Open email draft' }))
  expect(await screen.findByText('Email draft opened.')).toBeInTheDocument()
  expect(backend.called('draft_report_email')[0].args).toMatchObject({
    to: ['a@example.com', 'b@example.com'],
    subject: 'Match Report: Lakeside vs. Ridgeview, September 12, 2026!',
    fileName: 'Match Report 2026-09-12 Lakeside vs Ridgeview v1.0.pdf',
  })
  expect(await screen.findByText(/Email draft opened for a@example\.com, b@example\.com/)).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/\bsent\b/i)
})

test('without a mail app, the PDF and the text can be taken along by hand', async () => {
  const db = await issued()
  mockBackend(status(), { draft_report_email: () => 'noMailApp', save_report_pdf: () => true })
  renderApp('/matches/1/report', db)
  await click('Email report')
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Open email draft' }))
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText(/No mail app could open a draft/)).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Copy email text' }))
  expect(await navigator.clipboard.readText()).toMatch(/^Hello,/)
  await user.click(within(dialog).getByRole('button', { name: 'Save PDF' }))
  await waitFor(async () => expect((await listVersions(db, 1))[0].activity).toMatchObject([{ kind: 'pdf_saved' }]))
})

test('copy, open and submit', async () => {
  const db = await issued()
  const backend = mockBackend(status(), { open_report_pdf: () => null })
  renderApp('/matches/1/report', db)
  await click('Copy text')
  expect(await navigator.clipboard.readText()).toBe(renderText((await listVersions(db, 1))[0].content))
  await user.click(screen.getAllByRole('button', { name: 'Open PDF' })[0])
  await waitFor(() => expect(backend.called('open_report_pdf')).toHaveLength(1))
  await click('Mark as submitted')
  expect(await screen.findByText(/^Marked as submitted/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Mark as submitted' })).toBeNull()
})

test('a match that has a report says how many versions go with it', async () => {
  const db = await issued()
  await saveReport(db, 1, { comments: 'x' })
  await finalise(db, 1, { reason: 'x', showChanges: true })
  renderApp('/matches/1', db)
  await click('Delete match')
  expect(await screen.findByText(/This also deletes 1 event and 1 report with 2 final versions\./)).toBeInTheDocument()
})

test('a template is made from the standard one, extended and reordered, and then used', async () => {
  const db = await setup()
  await startReport(db, 1)
  renderApp('/settings/templates', db)
  await click('Add template')
  await user.type(screen.getByLabelText('Name'), 'Piedmont')
  await user.selectOptions(screen.getByLabelText('League'), await screen.findByRole('option', { name: 'Piedmont' }))
  await click('Add question to Comments')
  await user.type(screen.getByLabelText('Question 2'), 'Pitch marked')
  await user.selectOptions(screen.getByLabelText('Answer to question 2'), 'Choice')
  await user.type(screen.getByLabelText('Choices for question 2, one per line'), 'Well{Enter}Badly')
  await user.click(screen.getByLabelText('Question 2 is required'))
  await click('Move question 2 up')
  await click('Save')
  expect(await screen.findAllByRole('cell', { name: 'Piedmont' })).toHaveLength(2)
  const [template] = await listTemplates(db)
  expect(template.definition.sections[0].fields).toMatchObject([
    { label: 'Pitch marked', kind: 'choice', options: ['Well', 'Badly'], required: true },
    { label: 'Comments' },
  ])
  // The report that was already started offers it.
  await user.click(screen.getByRole('link', { name: 'Matches & Reports' }))
  await user.click(await screen.findByRole('link', { name: 'Lakeside vs. Ridgeview' }))
  await user.click(await screen.findByRole('link', { name: 'Report' }))
  await click('Use “Piedmont”')
  await user.selectOptions(await screen.findByLabelText('Pitch marked'), 'Well')
  await waitFor(async () => expect((await getReport(db, 1))?.content.values).toMatchObject({ [template.definition.sections[0].fields[0].id]: 'Well' }))
})

test('your details can be changed in Settings', async () => {
  const db = await setup()
  renderApp('/settings/you', db)
  const name = await screen.findByLabelText('Your name')
  await waitFor(() => expect(name).toHaveValue('Alex Sample'))
  await user.clear(name)
  await user.type(name, 'New Name')
  await click('Save')
  expect(await screen.findByText('Saved.')).toBeInTheDocument()
})

test('when the PDF cannot be opened, it says so and why', async () => {
  mockBackend(status(), {
    open_report_pdf: () => {
      throw 'No app can open it.' // Rust errors arrive as plain text
    },
  })
  renderApp('/matches/1/report', await issued())
  await user.click((await screen.findAllByRole('button', { name: 'Open PDF' }))[0])
  expect(await screen.findByRole('alert')).toHaveTextContent('The PDF could not be opened. No app can open it.')
})
