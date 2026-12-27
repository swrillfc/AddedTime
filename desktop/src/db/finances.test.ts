import { emptyExpense, emptyFee, emptyTrip, toFeeDraft, toTripDraft } from '@/domain/finances'
import { emptyMatch } from '@/domain/matches/match'
import { emptyRegistration } from '@/domain/registrations'
import {
  addFees,
  addTrips,
  deleteFee,
  feeForMatch,
  filesOf,
  addFile,
  deleteExpense,
  listExpenses,
  listFees,
  listTrips,
  markPaid,
  matchesWithoutDrive,
  matchesWithoutFee,
  matchMoney,
  removeFile,
  saveExpense,
  saveFee,
  savePayRate,
  saveMileageRate,
  saveTaxYear,
  saveTrip,
  taxData,
  taxYears,
  tripForMatch,
} from './finances'
import { saveMatch } from './matches'
import { deleteRegistration, saveRegistration } from './registrations'
import { createTestDb } from './testDb'
import type { Db } from './types'
import { saveVenue } from './venues'

async function seeded(): Promise<Db> {
  const db = createTestDb()
  await db.batch([
    { sql: "INSERT INTO assigners (name, issues_1099) VALUES ('Pat', 1)", params: [] },
    {
      sql: "INSERT INTO leagues (name, default_assigner_id, default_platform_id, pay_lag_days) VALUES ('Youth', 1, 2, 14)",
      params: [],
    },
  ])
  await saveVenue(db, {
    name: 'Park',
    address: '',
    location: '',
    roundTripMiles: '40.5',
    notes: '',
    fields: [
      { name: '1', surface: 'grass' },
      { name: '2', surface: 'grass' },
    ],
  })
  await saveVenue(db, {
    name: 'Far',
    address: '',
    location: '',
    roundTripMiles: '',
    notes: '',
    fields: [{ name: '1', surface: 'grass' }],
  })
  return db
}
const match = (db: Db, date: string, home: string, fieldId = '1', status = 'completed', time = '') =>
  saveMatch(db, {
    ...emptyMatch(date, 'America/New_York'),
    status: status as 'completed',
    time,
    leagueId: '1',
    myRoleId: '1',
    fieldId,
    home,
    away: 'B',
  })
const rate = (amount: string) => ({ leagueId: '1', ageGroupId: '', roleId: '', amount, from: '', to: '' })

test('a match starts its fee from the pay rate, the league and the assigner', async () => {
  const db = await seeded()
  await match(db, '2026-09-12', 'A')
  expect((await feeForMatch(db, 1)).amount).toBe('')
  await savePayRate(db, rate('60'))
  const draft = await feeForMatch(db, 1)
  expect(draft).toMatchObject({
    matchId: 1,
    amount: '60.00',
    assignerId: '1',
    platformId: '2',
    expectedOn: '2026-09-26',
    on1099: true,
  })
  await saveFee(db, draft)
  expect((await listFees(db))[0]).toMatchObject({
    amount_cents: 6000,
    home: 'A',
    league: 'Youth',
    platform: 'RefPay',
    status: 'pending',
  })
})

test('matches you worked without a fee are listed, and those with a rate can be added at once', async () => {
  const db = await seeded()
  await savePayRate(db, rate('60'))
  for (const [home, status] of [
    ['A', 'completed'],
    ['S', 'scheduled'],
    ['C', 'cancelled'],
    ['F', 'forfeit'],
  ])
    await match(db, '2026-09-12', home, '1', status)
  const missing = await matchesWithoutFee(db)
  expect(missing.map((m) => [m.home, m.suggested])).toEqual([
    ['A', 6000],
    ['F', 6000],
  ])
  await addFees(
    db,
    missing.map((m) => m.id),
  )
  expect(await matchesWithoutFee(db)).toEqual([])
  expect((await listFees(db)).map((f) => f.amount_cents)).toEqual([6000, 6000])
})

test('a second pay rate for the same thing and day is refused in words', async () => {
  const db = await seeded()
  await savePayRate(db, rate('60'))
  expect(await savePayRate(db, rate('70'))).toEqual({
    ok: false,
    errors: { from: 'There is already a rate for this from that day' },
  })
  expect((await savePayRate(db, rate('70'), 1)).ok).toBe(true)
})

test('one deposit pays several fees, and an earlier part payment keeps its own date', async () => {
  const db = await seeded()
  await saveFee(db, emptyFee({ amount: '60', expectedOn: '2026-09-01' }))
  await saveFee(db, emptyFee({ amount: '80', paid: '30', paidOn: '2026-10-01' }))
  await markPaid(db, [1, 2], '2026-10-05', 'D-77')
  const fees = await listFees(db)
  expect(fees.map((f) => [f.status, f.paid_cents, f.paid_on, f.payout_ref])).toEqual([
    ['paid', 6000, '2026-10-05', 'D-77'],
    ['paid', 3000, '2026-10-01', null],
    ['paid', 5000, '2026-10-05', 'D-77'],
  ])
  await saveFee(db, { ...toFeeDraft(fees[0]), status: 'pending', paidOn: '', payoutRef: '' }, fees[0].id)
  await deleteFee(db, 2)
  expect(await listFees(db)).toMatchObject([{ status: 'pending', paid_cents: null }, { amount_cents: 5000 }])
})

test('two matches at one venue on one day are one drive', async () => {
  const db = await seeded()
  await match(db, '2026-09-12', 'Late', '2', 'completed', '15:00')
  await match(db, '2026-09-12', 'Early', '1', 'completed', '09:00')
  await match(db, '2026-09-13', 'Next', '1')
  await match(db, '2026-09-13', 'Far away', '3')
  await match(db, '2026-09-14', 'Nowhere', '')
  const missing = await matchesWithoutDrive(db)
  expect(missing.map((d) => [d.date, d.destination, d.miles, d.matchIds])).toEqual([
    ['2026-09-13', 'Far', '', [4]],
    ['2026-09-13', 'Park', '40.5', [3]],
    ['2026-09-12', 'Park', '40.5', [2, 1]],
  ])
  expect(missing[2].purpose).toBe('Referee: Early vs. B, Late vs. B')
  expect(await tripForMatch(db, 1)).toMatchObject({ matchIds: [2, 1], miles: '40.5' })
  await addTrips(
    db,
    missing.filter((d) => d.miles),
  )
  expect((await matchesWithoutDrive(db)).map((d) => d.destination)).toEqual(['Far'])
  const trips = await listTrips(db, 2026)
  expect(trips.map((t) => t.matchIds)).toEqual([[3], [1, 2]])
  await saveTrip(db, { ...toTripDraft(trips[1]), matchIds: [2], miles: '41' }, trips[1].id)
  expect((await listTrips(db, 2026))[1]).toMatchObject({ miles: 41, matchIds: [2] })
  expect((await matchMoney(db, 2)).trips).toHaveLength(1)
})

test('an expense keeps the share its category had that day', async () => {
  const db = await seeded()
  const meals = (
    await db.select<{ id: number }>("SELECT id FROM expense_categories WHERE name = 'Tournament Meals'")
  )[0].id
  await saveExpense(db, { ...emptyExpense('2026-05-01'), categoryId: String(meals), amount: '20.00' })
  await db.batch([{ sql: 'UPDATE expense_categories SET deductible_pct = 0', params: [] }])
  const [expense] = await listExpenses(db, 2026)
  expect(expense).toMatchObject({ deductible_pct: 50, deduction_cents: 1000, line: '24b Deductible meals' })
  const same = {
    date: '2026-05-01',
    categoryId: String(meals),
    matchId: null,
    registrationId: null,
    vendor: '',
    description: '',
    amount: '30',
    businessPct: '100',
    notes: '',
  }
  await saveExpense(db, same, expense.id)
  expect((await listExpenses(db, 2026))[0].deduction_cents).toBe(1500)
  await saveExpense(db, { ...same, categoryId: '1' }, expense.id)
  expect((await listExpenses(db, 2026))[0].deductible_pct).toBe(0)
})

test('files belong to an expense or a registration, and deleting the owner says which to remove', async () => {
  const db = await seeded()
  await saveRegistration(db, { ...emptyRegistration(), name: 'NISOA' })
  await saveExpense(db, { ...emptyExpense('2026-05-01'), categoryId: '1', amount: '20', registrationId: 1 })
  const file = (n: string) => ({
    relPath: `receipts/${n}.pdf`,
    originalName: `${n}.pdf`,
    mime: 'application/pdf',
    bytes: 9,
    sha256: n,
  })
  await addFile(db, { expense: 1 }, file('a'))
  await addFile(db, { registration: 1 }, file('b'))
  expect((await filesOf(db, { expense: 1 })).map((f) => f.originalName)).toEqual(['a.pdf'])
  expect(await deleteRegistration(db, 1)).toEqual(['receipts/b.pdf'])
  expect(await listExpenses(db, 2026)).toMatchObject([{ registration_id: null }])
  const [a] = await filesOf(db, { expense: 1 })
  expect(await removeFile(db, { expense: 1 }, a.id)).toEqual(['receipts/a.pdf'])
  await addFile(db, { expense: 1 }, file('c'))
  expect(await deleteExpense(db, 1)).toEqual(['receipts/c.pdf'])
})

test('a tax year holds what was paid, driven and spent in it', async () => {
  const db = await seeded()
  await saveFee(db, emptyFee({ amount: '100', status: 'paid', paidOn: '2026-01-02' }))
  await saveFee(db, emptyFee({ amount: '80', paid: '30', paidOn: '2026-12-31', on1099: true }))
  await saveFee(db, emptyFee({ amount: '70', status: 'paid', paidOn: '2027-01-01' }))
  await saveFee(db, emptyFee({ amount: '50', status: 'paid', paidOn: '2026-03-01', taxable: false }))
  await saveTrip(db, emptyTrip('2026-06-30', { destination: 'Park', purpose: 'x', miles: '100' }))
  await saveTrip(db, emptyTrip('2026-07-01', { destination: 'Park', purpose: 'x', miles: '100' }))
  await saveTrip(db, emptyTrip('2026-07-02', { destination: 'Park', purpose: 'x', miles: '100', deductible: false }))
  await saveTrip(db, emptyTrip('2024-07-02', { destination: 'Park', purpose: 'x', miles: '100' }))
  await saveExpense(db, { ...emptyExpense('2026-05-01'), categoryId: '1', amount: '20' })
  const tax = await taxData(db, 2026)
  expect(tax.income.map((f) => f.paid_cents)).toEqual([10000, 3000])
  expect(tax.trips.map((t) => t.deduction_cents)).toEqual([7250, 7600])
  expect(tax.expenses.map((e) => e.deduction_cents)).toEqual([2000])
  expect(tax.settings).toMatchObject({ ss_wage_base_cents: 18450000, income_tax_reserve_bp: 0 })
  expect((await taxData(db, 2024)).trips).toMatchObject([{ rate_mills: null, deduction_cents: null }])
  expect((await taxData(db, 2024)).settings).toBeNull()
  expect(await taxYears(db, 2026)).toEqual([2027, 2026, 2024])
})

test('tax settings and mileage rates are kept, and saved again in place', async () => {
  const db = await seeded()
  await saveTaxYear(db, 2028, { wageBase: '200000', wages: '1000', reservePct: '20' })
  await saveTaxYear(db, 2028, { wageBase: '200000', wages: '2000', reservePct: '20' })
  expect((await taxData(db, 2028)).settings).toMatchObject({ w2_ss_wages_cents: 200000, income_tax_reserve_bp: 2000 })
  await saveTrip(db, emptyTrip('2027-02-01', { destination: 'P', purpose: 'x', miles: '10' }))
  expect((await taxData(db, 2027)).trips[0]).toMatchObject({ deduction_cents: 760, standIn: true })
  await saveMileageRate(db, { from: '2027-01-01', cents: '77', source: '' })
  await saveMileageRate(db, { from: '2027-01-01', cents: '78', source: '' })
  expect((await taxData(db, 2027)).trips[0]).toMatchObject({ deduction_cents: 780, standIn: false })
})
