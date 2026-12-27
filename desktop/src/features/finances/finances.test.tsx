import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  listExpenses,
  listFees,
  listMileageRates,
  listTrips,
  saveExpense,
  saveFee,
  savePayRate,
  saveTrip,
} from '@/db/finances'
import { saveMatch } from '@/db/matches'
import { saveRegistration } from '@/db/registrations'
import { createTestDb } from '@/db/testDb'
import { saveVenue } from '@/db/venues'
import { emptyExpense, emptyFee, emptyTrip } from '@/domain/finances'
import { emptyMatch } from '@/domain/matches/match'
import { addDays, emptyRegistration, today } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'

const user = userEvent.setup()
const YEAR = Number(today().slice(0, 4))
const PDF = {
  relPath: 'receipts/file-1.pdf',
  originalName: 'Hotel.pdf',
  mime: 'application/pdf',
  bytes: 9,
  sha256: 'x',
}
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const typeIn = async (label: string | RegExp, text: string) => {
  const field = screen.getByLabelText(label)
  await user.clear(field)
  await user.type(field, text)
}
const pick = async (label: string, option: string) =>
  user.selectOptions(
    screen.getByLabelText(label),
    await within(screen.getByLabelText(label)).findByRole('option', { name: option }),
  )

async function played(count = 2) {
  const db = createTestDb()
  await db.batch([{ sql: "INSERT INTO leagues (name, pay_lag_days) VALUES ('Youth', 5)", params: [] }])
  await saveVenue(db, {
    name: 'Park',
    address: '',
    location: '',
    roundTripMiles: '40',
    notes: '',
    fields: [{ name: '1', surface: 'grass' }],
  })
  for (let i = 0; i < count; i++)
    await saveMatch(db, {
      ...emptyMatch(addDays(today(), -10), 'America/New_York'),
      status: 'completed',
      leagueId: '1',
      myRoleId: '1',
      fieldId: '1',
      home: `Home ${i + 1}`,
      away: 'Away',
    })
  return db
}

test('a pay rate fills in the fees of matches already worked, and one deposit pays them', async () => {
  const db = await played()
  renderApp('/finances', db)
  const missing = await screen.findByRole('region', { name: 'Matches without a fee' })
  expect(missing).toHaveTextContent('Home 1 vs. Away')
  await user.click(screen.getByRole('link', { name: 'Pay rates' }))
  await user.click(await button('Add pay rate'))
  await pick('League', 'Youth')
  await typeIn('Amount ($)', '62.50')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('cell', { name: '$62.50' })

  await user.click(screen.getByRole('link', { name: 'Fees' }))
  await user.click(await button('Add 2 fees from your pay rates'))
  const waiting = await screen.findByRole('region', { name: 'Waiting for payment' })
  expect(waiting).toHaveTextContent('$125.00')
  expect(waiting).toHaveTextContent('late')
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Matches without a fee' })).toBeNull())

  await user.click(within(waiting).getByLabelText('Select all'))
  await user.click(await button('Mark 2 paid'))
  expect(screen.getByLabelText('Paid on')).toHaveValue(today())
  await typeIn('Deposit or reference', 'D-9')
  await user.click(screen.getByRole('button', { name: 'Mark paid' }))
  await screen.findByText('Nothing is waiting for payment.')
  expect(await screen.findByRole('region', { name: `Received in ${YEAR}` })).toHaveTextContent('$125.00')
  expect((await listFees(db)).map((f) => f.payout_ref)).toEqual(['D-9', 'D-9'])
})

test('the match page holds its fee, its drive and what it cost', async () => {
  const db = await played()
  await savePayRate(db, { leagueId: '1', ageGroupId: '', roleId: '', amount: '60', from: '', to: '' })
  renderApp('/matches/1/money', db)
  await user.click(await button('Add fee'))
  expect(screen.getByLabelText('Amount ($)')).toHaveValue('60.00')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('cell', { name: '$60.00' })
  await user.click(await button('Add drive'))
  expect(screen.getByLabelText('To')).toHaveValue('Park')
  expect(screen.getByText('This drive covers 2 matches that day.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('40 miles')
  expect(screen.queryByRole('button', { name: 'Add drive' })).toBeNull()
  await user.click(await button('Add expense'))
  await pick('Category', 'Field Supplies')
  await typeIn('Amount ($)', '8')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('cell', { name: '$8.00' })
  expect(await listExpenses(db, YEAR)).toMatchObject([{ match_id: 1 }])
})

test('drives with known distances are logged together; the others ask for the miles', async () => {
  const db = await played()
  await saveVenue(db, {
    name: 'Far',
    address: '',
    location: '',
    roundTripMiles: '',
    notes: '',
    fields: [{ name: '1', surface: 'grass' }],
  })
  await saveMatch(db, {
    ...emptyMatch(addDays(today(), -10), 'America/New_York'),
    status: 'completed',
    myRoleId: '1',
    fieldId: '2',
    home: 'C',
    away: 'D',
  })
  const year = Number(addDays(today(), -10).slice(0, 4))
  renderApp(`/finances/drives?year=${year}`, db)
  await user.click(await button('Log 1 drive'))
  await screen.findByRole('cell', { name: 'Home to Park' })
  await user.click(await button(/^Log drive to Far/))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByLabelText('Miles, return included')).toHaveAccessibleDescription('Enter miles, such as 42.5')
  await typeIn('Miles, return included', '88')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('cell', { name: 'Home to Far' })
  expect((await listTrips(db, year)).map((t) => t.miles).sort()).toEqual([40, 88])
})

test('a year without its own mileage rate says so until one is added', async () => {
  const db = createTestDb()
  await saveTrip(db, emptyTrip('2029-02-01', { destination: 'Park', purpose: 'x', miles: '100' }))
  renderApp('/finances/drives?year=2029', db)
  await screen.findByText(/No 2029 rate has been added/)
  await user.click(await button('Add rate'))
  await typeIn('Cents per mile', '80')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByText(/No 2029 rate has been added/)).toBeNull())
  expect((await listMileageRates(db))[0]).toMatchObject({ effective_from: '2029-01-01', rate_mills: 800 })
  expect(screen.getAllByText('$80.00').length).toBeGreaterThan(0)
})

test('an expense keeps its receipt, and deleting it removes the copy', async () => {
  const db = createTestDb()
  const { called } = mockBackend(undefined, {
    add_receipt: () => PDF,
    open_receipt: () => null,
    delete_receipts: () => null,
  })
  await saveExpense(db, { ...emptyExpense(), categoryId: '1', vendor: 'Inn', amount: '120' })
  renderApp('/finances/expenses', db)
  await user.click(await button('Edit Inn'))
  await user.click(await button('Add file'))
  await user.click(await button('Open Hotel.pdf'))
  expect(called('open_receipt')[0].args).toEqual({ relPath: PDF.relPath })
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(await button('Delete Inn'))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(called('delete_receipts')[0].args).toEqual({ relPaths: [PDF.relPath] }))
  expect(await listExpenses(db, YEAR)).toEqual([])
})

test('a registration keeps its certificate, and its fee becomes an expense once', async () => {
  const db = createTestDb()
  mockBackend(undefined, { add_receipt: () => ({ ...PDF, originalName: 'Card.pdf' }) })
  await saveRegistration(db, { ...emptyRegistration(), name: 'NISOA', fee: '95' })
  renderApp('/registrations', db)
  await user.click(await button('Edit NISOA'))
  await user.click(await button('Add file'))
  await button('Open Card.pdf')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(await button('Record fee of NISOA'))
  expect(screen.getByLabelText('Amount ($)')).toHaveValue('95.00')
  await waitFor(() =>
    expect(screen.getByLabelText('Category')).toHaveDisplayValue('Certification, Clinic & Background Check'),
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () =>
    expect(await listExpenses(db, YEAR)).toMatchObject([{ amount_cents: 9500, vendor: 'NISOA', registration_id: 1 }]),
  )
  await user.click(await button('Record fee of NISOA'))
  expect(await screen.findByText(`Already recorded: $95.00 on ${formatDate(today())}.`)).toBeInTheDocument()
})

test('the tax page adds up, can leave drives out, and saves every row to a file', async () => {
  const db = createTestDb()
  const { called } = mockBackend(undefined, { save_csv: () => true })
  await saveFee(db, emptyFee({ amount: '6000', status: 'paid', paidOn: '2026-03-01' }))
  await saveTrip(db, emptyTrip('2026-03-01', { destination: 'Park', purpose: 'x', miles: '1000' }))
  renderApp('/finances/taxes?year=2026', db)
  const table = await screen.findByRole('table', { name: 'Profit' })
  expect(table).not.toHaveTextContent('-$0.00')
  await waitFor(() => expect(within(table).getByRole('row', { name: /^Net profit/ })).toHaveTextContent('$5,275.00'))
  expect(within(table).getByRole('row', { name: /Car and truck/ })).toHaveTextContent('1,000 miles')
  await user.click(screen.getByLabelText('Deduct drives'))
  await waitFor(() => expect(within(table).getByRole('row', { name: /^Net profit/ })).toHaveTextContent('$6,000.00'))
  await user.click(await button('Change'))
  await typeIn('Income tax to set aside (%)', '20')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('row', { name: /^Income tax to set aside/ })).toHaveTextContent('$1,115.22')
  await user.click(await button('Save for a spreadsheet'))
  expect(await screen.findByText('Saved.')).toBeInTheDocument()
  expect(called('save_csv')[0].args).toMatchObject({ fileName: 'Added Time taxes 2026.csv' })
})

test('a year without drives has no line for them', async () => {
  renderApp('/finances/taxes?year=2026')
  const table = await screen.findByRole('table', { name: 'Profit' })
  expect(table).not.toHaveTextContent('Car and truck')
  expect(table).not.toHaveTextContent('-$0.00')
})

test('a year without a wage base asks for it instead of guessing', async () => {
  renderApp('/finances/taxes?year=2031')
  await screen.findByText(/Add the 2031 Social Security wage base/)
  expect(screen.queryByRole('table', { name: 'Tax to set aside' })).toBeNull()
})

test('the dashboard says what the matches it shows earned', async () => {
  const db = await played()
  await saveFee(db, emptyFee({ matchId: 1, amount: '60', status: 'paid', paidOn: today() }))
  await saveFee(db, emptyFee({ matchId: 2, amount: '45' }))
  renderApp('/', db)
  expect(await screen.findByText('$60.00 received')).toBeInTheDocument()
  expect(screen.getByText('$45.00 waiting')).toBeInTheDocument()
})
