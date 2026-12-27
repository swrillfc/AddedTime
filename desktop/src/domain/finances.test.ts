import {
  estimateTax,
  emptyExpense,
  emptyFee,
  emptyTrip,
  type FeeRow,
  feeState,
  parseCents,
  type PayRate,
  payRateFor,
  rateFor,
  validateExpense,
  validateFee,
  validatePayRate,
  validateRate,
  validateTaxYear,
  validateTrip,
} from './finances'

const errorsOf = (r: { ok: boolean; errors?: Record<string, string> }) => (r.ok ? {} : r.errors)

test('amounts are read as typed, and nothing else is', () => {
  expect(['45', '$1,250.5', ' 0.07 ', '19.99'].map(parseCents)).toEqual([4500, 125050, 7, 1999])
  for (const bad of ['', 'abc', '-5', '1.234', '1e3', '12345678']) expect(parseCents(bad)).toBeNull()
})

const rate = (over: Partial<PayRate>): PayRate => ({
  id: 1,
  league_id: null,
  age_group_id: null,
  role_id: null,
  amount_cents: 1000,
  effective_from: '2000-01-01',
  effective_to: null,
  ...over,
})
const match = { date: '2026-09-12', leagueId: 1, ageGroupId: 2, roleId: 3 }

test('the most specific pay rate in force that day wins, then the newest', () => {
  const pick = (...rates: PayRate[]) => payRateFor(rates, match)?.amount_cents ?? null
  expect(pick()).toBeNull()
  expect(
    pick(rate({}), rate({ league_id: 1, amount_cents: 2 }), rate({ league_id: 1, role_id: 3, amount_cents: 3 })),
  ).toBe(3)
  expect(pick(rate({ league_id: 9 }), rate({ role_id: 4 }))).toBeNull()
  expect(pick(rate({ amount_cents: 5 }), rate({ amount_cents: 6, effective_from: '2026-09-12' }))).toBe(6)
  expect(pick(rate({ amount_cents: 5 }), rate({ amount_cents: 6, effective_from: '2026-09-13' }))).toBe(5)
  expect(pick(rate({ effective_to: '2026-09-11' }))).toBeNull()
  expect(pick(rate({ effective_to: '2026-09-12' }))).toBe(1000)
  // Equal in detail: the league counts for more than the age group, and that for more than the role.
  expect(
    pick(
      rate({ role_id: 3, amount_cents: 1 }),
      rate({ age_group_id: 2, amount_cents: 2 }),
      rate({ league_id: 1, amount_cents: 3 }),
    ),
  ).toBe(3)
})

test('a fee is paid in full unless told otherwise', () => {
  const paid = validateFee({ ...emptyFee(), amount: '80', status: 'paid', paidOn: '2026-10-01' })
  expect(paid.ok && paid.values).toMatchObject({ amount_cents: 8000, paid_cents: 8000, paid_on: '2026-10-01' })
  const part = validateFee({ ...emptyFee(), amount: '80', paid: '30', paidOn: '2026-10-01' })
  expect(part.ok && part.values).toMatchObject({ status: 'pending', paid_cents: 3000 })
  const none = validateFee({ ...emptyFee(), amount: '80', paid: '', paidOn: '' })
  expect(none.ok && none.values).toMatchObject({ paid_cents: null, paid_on: null })
})

test('a fee says what is missing', () => {
  expect(errorsOf(validateFee({ ...emptyFee(), amount: '' }))).toEqual({ amount: 'Enter an amount, such as 45.00' })
  expect(errorsOf(validateFee({ ...emptyFee(), amount: '80', status: 'paid' }))).toEqual({ paidOn: 'Required' })
  expect(errorsOf(validateFee({ ...emptyFee(), amount: '80', paid: '30' }))).toEqual({ paidOn: 'Required' })
  expect(errorsOf(validateFee({ ...emptyFee(), amount: '80', paidOn: '2026-10-01' }))).toEqual({
    paid: 'Enter what you received, or mark the fee Paid',
  })
})

test('what is still owed, and whether it is late', () => {
  const fee = (over: Partial<FeeRow>) =>
    ({ amount_cents: 8000, paid_cents: null, status: 'pending', expected_on: '2026-10-01', ...over }) as FeeRow
  expect(feeState(fee({}), '2026-10-01')).toEqual({ owed: 8000, late: false })
  expect(feeState(fee({}), '2026-10-02')).toEqual({ owed: 8000, late: true })
  expect(feeState(fee({ paid_cents: 3000, status: 'disputed', expected_on: null }), '2026-10-02')).toEqual({
    owed: 5000,
    late: false,
  })
  expect(feeState(fee({ paid_cents: 3000, status: 'written_off' }), '2026-10-02').owed).toBe(0)
  expect(feeState(fee({ paid_cents: 7500, status: 'paid' }), '2026-10-02').owed).toBe(0)
  expect(feeState(fee({ paid_cents: 9000 }), '2026-10-02')).toEqual({ owed: 0, late: false })
})

test('drives and expenses need what a tax record needs', () => {
  expect(errorsOf(validateTrip({ ...emptyTrip(), date: '', miles: '0' }))).toEqual({
    date: 'Enter a valid date',
    destination: 'Required',
    purpose: 'Required',
    miles: 'Enter miles, such as 42.5',
  })
  const trip = validateTrip({ ...emptyTrip('2026-09-12'), destination: 'Park', purpose: 'Match', miles: '1,042.5' })
  expect(trip.ok && trip.values).toMatchObject({ origin: 'Home', miles: 1042.5, is_deductible: 1 })
  expect(errorsOf(validateExpense({ ...emptyExpense(''), amount: '0', businessPct: '101' }))).toEqual({
    date: 'Enter a valid date',
    categoryId: 'Required',
    amount: 'Enter an amount, such as 45.00',
    businessPct: 'Enter 0 to 100',
  })
})

test('pay rates, mileage rates and tax settings are checked', () => {
  const pay = validatePayRate({ leagueId: '1', ageGroupId: '', roleId: '', amount: '60', from: '', to: '' })
  expect(pay.ok && pay.values).toMatchObject({
    league_id: 1,
    role_id: null,
    effective_from: '2000-01-01',
    effective_to: null,
  })
  expect(
    errorsOf(
      validatePayRate({ leagueId: '', ageGroupId: '', roleId: '', amount: 'x', from: '2026-02-01', to: '2026-01-01' }),
    ),
  ).toEqual({
    amount: 'Enter an amount, such as 45.00',
    to: 'Before the start date',
  })
  const cents = validateRate({ from: '2027-01-01', cents: '72.5', source: '' })
  expect(cents.ok && cents.values).toEqual({ effective_from: '2027-01-01', rate_mills: 725, source: null })
  expect(errorsOf(validateRate({ from: '2027-01-01', cents: '0.725', source: '' }))).toEqual({
    cents: 'Enter cents per mile, such as 72.5',
  })
  const year = validateTaxYear({ wageBase: '184,500', wages: '', reservePct: '22.5' })
  expect(year.ok && year.values).toEqual({
    ss_wage_base_cents: 18450000,
    w2_ss_wages_cents: 0,
    income_tax_reserve_bp: 2250,
  })
  expect(errorsOf(validateTaxYear({ wageBase: '', wages: 'x', reservePct: '101' }))).toEqual({
    wageBase: 'Enter an amount, such as 184,500.00',
    wages: 'Enter an amount, such as 60,000.00',
    reservePct: 'Enter 0 to 100',
  })
})

test('the rate is the one on the day, and last year’s is only a stand-in', () => {
  const rates = [
    { effective_from: '2026-01-01', rate_mills: 725, source: null },
    { effective_from: '2026-07-01', rate_mills: 760, source: null },
  ]
  expect(rateFor(rates, '2026-06-30')).toEqual({ mills: 725, standIn: false })
  expect(rateFor(rates, '2026-07-01')).toEqual({ mills: 760, standIn: false })
  expect(rateFor(rates, '2027-01-01')).toEqual({ mills: 760, standIn: true })
  expect(rateFor(rates, '2025-12-31')).toBeNull()
})

const YEAR = { ss_wage_base_cents: 18450000, w2_ss_wages_cents: 0, income_tax_reserve_bp: 0 }
const on = (date: string, dollars: number) => ({ date, cents: dollars * 100 })

test('self-employment tax follows the design’s formula', () => {
  const t = estimateTax(
    {
      year: 2026,
      income: [on('2026-03-01', 6000)],
      mileage: [on('2026-03-01', 700)],
      expenses: [on('2026-03-01', 300)],
    },
    YEAR,
  )
  // 5000.00 x 0.9235 = 4617.50; 12.4% = 572.57; 2.9% = 133.9075
  expect(t).toMatchObject({
    gross: 600000,
    net: 500000,
    base: 461750,
    socialSecurity: 57257,
    medicare: 13391,
    seTax: 70648,
    reserve: 0,
  })
})

test('no tax below $400 of net earnings, and never on a loss', () => {
  const at = (dollars: number) =>
    estimateTax({ year: 2026, income: [on('2026-01-02', dollars)], mileage: [], expenses: [] }, YEAR)
  expect(at(433).seTax).toBe(0) // 399.88
  expect(at(434).seTax).toBeGreaterThan(0) // 400.80
  const loss = estimateTax(
    { year: 2026, income: [], mileage: [on('2026-01-02', 50)], expenses: [] },
    { ...YEAR, income_tax_reserve_bp: 2000 },
  )
  expect(loss).toMatchObject({ net: -5000, seTax: 0, reserve: 0 })
})

test('wages from another job use up the Social Security cap first', () => {
  const income = [on('2026-01-02', 10000)]
  const near = estimateTax({ year: 2026, income, mileage: [], expenses: [] }, { ...YEAR, w2_ss_wages_cents: 18400000 })
  expect(near.socialSecurity).toBe(6200) // 500.00 x 12.4%
  const over = estimateTax({ year: 2026, income, mileage: [], expenses: [] }, { ...YEAR, w2_ss_wages_cents: 20000000 })
  expect([over.socialSecurity, over.medicare]).toEqual([0, 26782])
})

test('each quarter sets aside what the earlier ones did not', () => {
  const t = estimateTax(
    {
      year: 2026,
      income: [on('2026-03-31', 3000), on('2026-04-01', 3000), on('2026-12-31', 1000)],
      mileage: [on('2026-06-01', 1500)],
      expenses: [],
    },
    { ...YEAR, income_tax_reserve_bp: 2000 },
  )
  expect(t.quarters.map((q) => [q.from, q.to, q.due])).toEqual([
    ['2026-01-01', '2026-03-31', '2026-04-15'],
    ['2026-04-01', '2026-05-31', '2026-06-15'],
    ['2026-06-01', '2026-08-31', '2026-09-15'],
    ['2026-09-01', '2026-12-31', '2027-01-15'],
  ])
  // The third quarter only has a deduction, and the fourth has not caught up with it.
  expect(t.quarters.map((q) => q.setAside > 0)).toEqual([true, true, false, false])
  const [a, b] = t.quarters
  expect(Math.abs(a.setAside - b.setAside)).toBeLessThanOrEqual(1) // each running total is rounded to the cent
  // Income tax is worked out after half the self-employment tax: 5500.00 - 388.56 = 5111.44.
  expect(t.reserve).toBe(102229)
})
