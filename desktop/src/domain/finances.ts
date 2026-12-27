import { blankToNull, type Checked, checked } from './checked'
import { isRealDate } from './taxonomies/validate'
import { today } from './registrations'

/** Cents from "1,250.50" or "$45", or null. */
export function parseCents(typed: string): number | null {
  const text = typed.trim().replace(/^\$/, '').replaceAll(',', '')
  return /^(\d{1,7}(\.\d{1,2})?|\.\d{1,2})$/.test(text) ? Math.round(Number(text) * 100) : null
}
const typedCents = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))
const typed = (value: string | number | null) => String(value ?? '')
const reference = (id: string) => (id ? Number(id) : null)

const NEEDS_AMOUNT = 'Enter an amount, such as 45.00'
const NEEDS_DATE = 'Enter a valid date'

// Pay rates

/** What a league pays. Null means any. */
export type PayRate = {
  id: number
  league_id: number | null
  age_group_id: number | null
  role_id: number | null
  amount_cents: number
  effective_from: string
  effective_to: string | null
}
export type PayRateDraft = {
  leagueId: string
  ageGroupId: string
  roleId: string
  amount: string
  from: string
  to: string
}

/** "Always", as the table stores it. */
export const ALWAYS = '2000-01-01'

export const toPayRateDraft = (r?: PayRate): PayRateDraft => ({
  leagueId: typed(r?.league_id ?? null),
  ageGroupId: typed(r?.age_group_id ?? null),
  roleId: typed(r?.role_id ?? null),
  amount: typedCents(r?.amount_cents ?? null),
  from: r && r.effective_from !== ALWAYS ? r.effective_from : '',
  to: r?.effective_to ?? '',
})

export type ForRate = { date: string; leagueId: number | null; ageGroupId: number | null; roleId: number }

/** The rate that names the most about the match, and of those the newest. */
export function payRateFor(rates: PayRate[], match: ForRate): PayRate | null {
  const wanted = [
    ['league_id', match.leagueId, 4],
    ['age_group_id', match.ageGroupId, 2],
    ['role_id', match.roleId, 1],
  ] as const
  const detail = (r: PayRate) => wanted.reduce((sum, [key, , weight]) => sum + (r[key] === null ? 0 : 10 + weight), 0)
  return (
    rates
      .filter((r) => r.effective_from <= match.date && (!r.effective_to || r.effective_to >= match.date))
      .filter((r) => wanted.every(([key, value]) => r[key] === null || r[key] === value))
      .sort((a, b) => detail(b) - detail(a) || b.effective_from.localeCompare(a.effective_from))[0] ?? null
  )
}

export function validatePayRate(draft: PayRateDraft): Checked<Omit<PayRate, 'id'>> {
  const errors: Record<string, string> = {}
  const amount_cents = parseCents(draft.amount)
  if (amount_cents === null) errors.amount = NEEDS_AMOUNT
  if (draft.from && !isRealDate(draft.from)) errors.from = NEEDS_DATE
  if (draft.to && !isRealDate(draft.to)) errors.to = NEEDS_DATE
  else if (draft.to && draft.to < (draft.from || ALWAYS)) errors.to = 'Before the start date'
  return checked(
    {
      league_id: reference(draft.leagueId),
      age_group_id: reference(draft.ageGroupId),
      role_id: reference(draft.roleId),
      amount_cents: amount_cents ?? 0,
      effective_from: draft.from || ALWAYS,
      effective_to: draft.to || null,
    },
    errors,
  )
}

// Fees

export const FEE_KINDS = {
  game: 'Match fee',
  travel: 'Travel pay',
  bonus: 'Bonus',
  cancellation: 'Cancellation fee',
  other: 'Other income',
} as const
export const FEE_STATUSES = {
  pending: 'Waiting',
  paid: 'Paid',
  disputed: 'Disputed',
  written_off: 'Written off',
} as const
export type FeeKind = keyof typeof FEE_KINDS
export type FeeStatus = keyof typeof FEE_STATUSES

export type FeeColumns = {
  match_id: number | null
  kind: FeeKind
  description: string | null
  amount_cents: number
  assigner_id: number | null
  platform_id: number | null
  status: FeeStatus
  expected_on: string | null
  paid_on: string | null
  paid_cents: number | null
  payout_ref: string | null
  is_taxable: 0 | 1
  on_1099: 0 | 1
  notes: string | null
}
export type FeeRow = FeeColumns & {
  id: number
  date: string | null
  home: string | null
  away: string | null
  league: string | null
  platform: string | null
}
export type FeeDraft = {
  matchId: number | null
  kind: FeeKind
  description: string
  amount: string
  assignerId: string
  platformId: string
  status: FeeStatus
  expectedOn: string
  paidOn: string
  /** Blank on a paid fee means all of it. */
  paid: string
  payoutRef: string
  taxable: boolean
  on1099: boolean
  notes: string
}

export const emptyFee = (part: Partial<FeeDraft> = {}): FeeDraft => ({
  matchId: null,
  kind: 'game',
  description: '',
  amount: '',
  assignerId: '',
  platformId: '',
  status: 'pending',
  expectedOn: '',
  paidOn: '',
  paid: '',
  payoutRef: '',
  taxable: true,
  on1099: false,
  notes: '',
  ...part,
})

export const toFeeDraft = (f: FeeColumns): FeeDraft => ({
  matchId: f.match_id,
  kind: f.kind,
  description: typed(f.description),
  amount: typedCents(f.amount_cents),
  assignerId: typed(f.assigner_id),
  platformId: typed(f.platform_id),
  status: f.status,
  expectedOn: typed(f.expected_on),
  paidOn: typed(f.paid_on),
  paid: f.status === 'paid' && f.paid_cents === f.amount_cents ? '' : typedCents(f.paid_cents),
  payoutRef: typed(f.payout_ref),
  taxable: !!f.is_taxable,
  on1099: !!f.on_1099,
  notes: typed(f.notes),
})

export function validateFee(draft: FeeDraft): Checked<FeeColumns> {
  const errors: Record<string, string> = {}
  const amount_cents = parseCents(draft.amount)
  if (amount_cents === null) errors.amount = NEEDS_AMOUNT
  if (draft.expectedOn && !isRealDate(draft.expectedOn)) errors.expectedOn = NEEDS_DATE

  let paid_cents = draft.paid.trim() ? parseCents(draft.paid) : null
  if (draft.paid.trim() && paid_cents === null) errors.paid = NEEDS_AMOUNT
  if (draft.status === 'paid' && !draft.paid.trim()) paid_cents = amount_cents
  const received = draft.status === 'paid' || !!draft.paid.trim()
  if (draft.paidOn && !isRealDate(draft.paidOn)) errors.paidOn = NEEDS_DATE
  else if (received && !draft.paidOn) errors.paidOn = 'Required'
  else if (!received && draft.paidOn) errors.paid = 'Enter what you received, or mark the fee Paid'

  return checked(
    {
      match_id: draft.matchId,
      kind: draft.kind,
      description: blankToNull(draft.description),
      amount_cents: amount_cents ?? 0,
      assigner_id: reference(draft.assignerId),
      platform_id: reference(draft.platformId),
      status: draft.status,
      expected_on: draft.expectedOn || null,
      paid_on: draft.paidOn || null,
      paid_cents,
      payout_ref: blankToNull(draft.payoutRef),
      is_taxable: draft.taxable ? 1 : 0,
      on_1099: draft.on1099 ? 1 : 0,
      notes: blankToNull(draft.notes),
    },
    errors,
  )
}

/** Late is the day after it was expected. */
export function feeState(fee: Pick<FeeRow, 'amount_cents' | 'paid_cents' | 'status' | 'expected_on'>, now: string) {
  const open = fee.status === 'pending' || fee.status === 'disputed'
  const owed = open ? Math.max(0, fee.amount_cents - (fee.paid_cents ?? 0)) : 0
  return { owed, late: owed > 0 && !!fee.expected_on && fee.expected_on < now }
}

export const feeName = (f: Pick<FeeRow, 'home' | 'away' | 'description' | 'kind'>) =>
  f.home ? `${f.home} vs. ${f.away}` : (f.description ?? FEE_KINDS[f.kind])

// Drives

export type TripColumns = {
  trip_date: string
  origin: string
  destination: string
  purpose: string
  miles: number
  is_deductible: 0 | 1
  notes: string | null
}
export type Trip = TripColumns & { id: number; matchIds: number[] }
export type TripDraft = {
  date: string
  origin: string
  destination: string
  purpose: string
  /** Return included. */
  miles: string
  deductible: boolean
  notes: string
  matchIds: number[]
}

export const emptyTrip = (date = today(), part: Partial<TripDraft> = {}): TripDraft => ({
  date,
  origin: 'Home',
  destination: '',
  purpose: '',
  miles: '',
  deductible: true,
  notes: '',
  matchIds: [],
  ...part,
})
export const toTripDraft = (t: Trip): TripDraft => ({
  date: t.trip_date,
  origin: t.origin,
  destination: t.destination,
  purpose: t.purpose,
  miles: String(t.miles),
  deductible: !!t.is_deductible,
  notes: typed(t.notes),
  matchIds: t.matchIds,
})

export function validateTrip(draft: TripDraft): Checked<TripColumns & { matchIds: number[] }> {
  const errors: Record<string, string> = {}
  if (!isRealDate(draft.date)) errors.date = NEEDS_DATE
  for (const key of ['origin', 'destination', 'purpose'] as const) if (!draft[key].trim()) errors[key] = 'Required'
  const text = draft.miles.trim().replaceAll(',', '')
  const miles = /^\d{0,5}(\.\d+)?$/.test(text) ? Number(text) : 0
  if (!miles) errors.miles = 'Enter miles, such as 42.5'
  return checked(
    {
      trip_date: draft.date,
      origin: draft.origin.trim(),
      destination: draft.destination.trim(),
      purpose: draft.purpose.trim(),
      miles,
      is_deductible: draft.deductible ? 1 : 0,
      notes: blankToNull(draft.notes),
      matchIds: draft.matchIds,
    },
    errors,
  )
}

export type MileageRate = { effective_from: string; rate_mills: number; source: string | null }
export type MileageRateDraft = { from: string; cents: string; source: string }

/** The rate on that day. A stand-in is an earlier year's, used until the IRS sets that year's. */
export function rateFor(rates: MileageRate[], date: string): { mills: number; standIn: boolean } | null {
  const rate = rates
    .filter((r) => r.effective_from <= date)
    .reduce<MileageRate | null>((a, b) => (a && a.effective_from > b.effective_from ? a : b), null)
  return rate && { mills: rate.rate_mills, standIn: rate.effective_from.slice(0, 4) !== date.slice(0, 4) }
}

export function validateRate(draft: MileageRateDraft): Checked<MileageRate> {
  const errors: Record<string, string> = {}
  if (!isRealDate(draft.from)) errors.from = NEEDS_DATE
  const cents = /^\d{1,3}(\.\d)?$/.test(draft.cents.trim()) ? Number(draft.cents) : 0
  // Below 10 is dollars typed as cents.
  if (cents < 10) errors.cents = 'Enter cents per mile, such as 72.5'
  return checked(
    { effective_from: draft.from, rate_mills: Math.round(cents * 10), source: blankToNull(draft.source) },
    errors,
  )
}

// Expenses

export type ExpenseColumns = {
  spent_on: string
  category_id: number
  match_id: number | null
  registration_id: number | null
  vendor: string | null
  description: string | null
  amount_cents: number
  business_pct: number
  notes: string | null
}
export type Expense = ExpenseColumns & {
  id: number
  category: string
  line: string | null
  deductible_pct: number
  deduction_cents: number
  home: string | null
  away: string | null
}
export type ExpenseDraft = {
  date: string
  categoryId: string
  matchId: number | null
  registrationId: number | null
  vendor: string
  description: string
  amount: string
  businessPct: string
  notes: string
}

export const emptyExpense = (date = today(), part: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
  date,
  categoryId: '',
  matchId: null,
  registrationId: null,
  vendor: '',
  description: '',
  amount: '',
  businessPct: '100',
  notes: '',
  ...part,
})
export const toExpenseDraft = (e: ExpenseColumns): ExpenseDraft => ({
  date: e.spent_on,
  categoryId: String(e.category_id),
  matchId: e.match_id,
  registrationId: e.registration_id,
  vendor: typed(e.vendor),
  description: typed(e.description),
  amount: typedCents(e.amount_cents),
  businessPct: String(e.business_pct),
  notes: typed(e.notes),
})

const isPercent = (text: string) => /^\d{1,3}(\.\d{1,2})?$/.test(text) && Number(text) <= 100

export function validateExpense(draft: ExpenseDraft): Checked<ExpenseColumns> {
  const errors: Record<string, string> = {}
  if (!isRealDate(draft.date)) errors.date = NEEDS_DATE
  if (!draft.categoryId) errors.categoryId = 'Required'
  const amount_cents = parseCents(draft.amount)
  if (!amount_cents) errors.amount = NEEDS_AMOUNT
  const pct = draft.businessPct.trim()
  if (!isPercent(pct) || !Number.isInteger(Number(pct))) errors.businessPct = 'Enter 0 to 100'
  return checked(
    {
      spent_on: draft.date,
      category_id: Number(draft.categoryId),
      match_id: draft.matchId,
      registration_id: draft.registrationId,
      vendor: blankToNull(draft.vendor),
      description: blankToNull(draft.description),
      amount_cents: amount_cents ?? 0,
      business_pct: Number(pct),
      notes: blankToNull(draft.notes),
    },
    errors,
  )
}

// Tax estimate

export type TaxYear = {
  ss_wage_base_cents: number
  /** Social Security wages from another job. They use up the cap first. */
  w2_ss_wages_cents: number
  /** Income tax to set aside, in hundredths of a percent. */
  income_tax_reserve_bp: number
}
export type TaxYearDraft = { wageBase: string; wages: string; reservePct: string }

export function validateTaxYear(draft: TaxYearDraft): Checked<TaxYear> {
  const errors: Record<string, string> = {}
  const base = parseCents(draft.wageBase)
  if (!base) errors.wageBase = 'Enter an amount, such as 184,500.00'
  const wages = draft.wages.trim() ? parseCents(draft.wages) : 0
  if (wages === null) errors.wages = 'Enter an amount, such as 60,000.00'
  const pct = draft.reservePct.trim() || '0'
  if (!isPercent(pct)) errors.reservePct = 'Enter 0 to 100'
  return checked(
    {
      ss_wage_base_cents: base ?? 0,
      w2_ss_wages_cents: wages ?? 0,
      income_tax_reserve_bp: Math.round(Number(pct) * 100),
    },
    errors,
  )
}

export type Dated = { date: string; cents: number }
export type TaxInput = { year: number; income: Dated[]; mileage: Dated[]; expenses: Dated[] }
type Totals = {
  gross: number
  mileage: number
  expenses: number
  net: number
  /** Net earnings from self-employment, as the tax counts them. */
  base: number
  socialSecurity: number
  medicare: number
  seTax: number
  reserve: number
}
export type Quarter = { from: string; to: string; due: string; setAside: number }
export type Estimate = Totals & { quarters: Quarter[] }

function totals({ income, mileage, expenses }: TaxInput, settings: TaxYear, until: string): Totals {
  const sum = (rows: Dated[]) => rows.reduce((total, r) => (r.date <= until ? total + r.cents : total), 0)
  const [gross, drives, spent] = [sum(income), sum(mileage), sum(expenses)]
  const net = gross - drives - spent
  const all = Math.max(0, net * 0.9235)
  const base = all < 40000 ? 0 : all // none is due below $400.00
  const room = Math.max(0, settings.ss_wage_base_cents - settings.w2_ss_wages_cents)
  const socialSecurity = Math.round(Math.min(base, room) * 0.124)
  const medicare = Math.round(base * 0.029)
  const seTax = socialSecurity + medicare
  // Half the self-employment tax comes off income before income tax.
  const reserve = Math.round((Math.max(0, net - seTax / 2) * settings.income_tax_reserve_bp) / 10000)
  return {
    gross,
    mileage: drives,
    expenses: spent,
    net,
    base: Math.round(base),
    socialSecurity,
    medicare,
    seTax,
    reserve,
  }
}

/** A planning estimate. Each quarter is the year so far, less what earlier quarters set aside. */
export function estimateTax(input: TaxInput, settings: TaxYear): Estimate {
  const y = input.year
  let before = 0
  const quarters = [
    [`${y}-01-01`, `${y}-03-31`, `${y}-04-15`],
    [`${y}-04-01`, `${y}-05-31`, `${y}-06-15`],
    [`${y}-06-01`, `${y}-08-31`, `${y}-09-15`],
    [`${y}-09-01`, `${y}-12-31`, `${y + 1}-01-15`],
  ].map(([from, to, due]) => {
    const { seTax, reserve } = totals(input, settings, to)
    const setAside = Math.max(0, seTax + reserve - before)
    before += setAside
    return { from, to, due, setAside }
  })
  return { ...totals(input, settings, `${y}-12-31`), quarters }
}
