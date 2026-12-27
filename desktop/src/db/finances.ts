import type { Checked } from '@/domain/checked'
import {
  emptyFee,
  emptyTrip,
  type Expense,
  type ExpenseColumns,
  type ExpenseDraft,
  type FeeColumns,
  type FeeDraft,
  type FeeRow,
  type ForRate,
  type MileageRate,
  type MileageRateDraft,
  type PayRate,
  type PayRateDraft,
  payRateFor,
  rateFor,
  type TaxYear,
  type TaxYearDraft,
  type Trip,
  type TripColumns,
  type TripDraft,
  validateExpense,
  validateFee,
  validatePayRate,
  validateRate,
  validateTaxYear,
  validateTrip,
} from '@/domain/finances'
import { addDays } from '@/domain/registrations'
import { getSetting } from './settings'
import type { Db, Param, Statement } from './types'

function write(table: string, values: Record<string, Param>, id?: number): Statement {
  const names = Object.keys(values)
  return id === undefined
    ? {
        sql: `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
        params: Object.values(values),
      }
    : {
        sql: `UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`,
        params: [...Object.values(values), id],
      }
}
const remove = async (db: Db, table: string, id: number) =>
  void (await db.batch([{ sql: `DELETE FROM ${table} WHERE id = ?`, params: [id] }]))
const inYear = (column: string) => `${column} BETWEEN ? || '-01-01' AND ? || '-12-31'`
const year = (y: number) => [String(y), String(y)]
/** You were there, so there is something to be paid for and a drive to log. */
const WORKED = "m.status IN ('completed', 'abandoned', 'suspended', 'forfeit')"

// Pay rates

export const listPayRates = (db: Db) =>
  db.select<PayRate & { league: string | null; ageGroup: string | null; role: string | null }>(
    `SELECT s.*, l.name AS league, g.name AS ageGroup, r.name AS role FROM fee_schedules s
     LEFT JOIN leagues l ON l.id = s.league_id LEFT JOIN age_groups g ON g.id = s.age_group_id
     LEFT JOIN roles r ON r.id = s.role_id
     ORDER BY l.name IS NULL, l.name COLLATE NOCASE, g.sort_order, r.sort_order, s.effective_from DESC`,
  )

export async function savePayRate(db: Db, draft: PayRateDraft, id?: number): Promise<Checked<Omit<PayRate, 'id'>>> {
  const result = validatePayRate(draft)
  if (!result.ok) return result
  const v = result.values
  const same = (await listPayRates(db)).some(
    (r) =>
      r.id !== id &&
      r.league_id === v.league_id &&
      r.age_group_id === v.age_group_id &&
      r.role_id === v.role_id &&
      r.effective_from === v.effective_from,
  )
  if (same) return { ok: false, errors: { from: 'There is already a rate for this from that day' } }
  await db.batch([write('fee_schedules', v, id)])
  return result
}
export const deletePayRate = (db: Db, id: number) => remove(db, 'fee_schedules', id)

// Fees

export const listFees = (db: Db) =>
  db.select<FeeRow>(
    `SELECT f.*, m.match_date AS date, m.home_team AS home, m.away_team AS away, l.name AS league, p.name AS platform
     FROM fees f LEFT JOIN matches m ON m.id = f.match_id LEFT JOIN leagues l ON l.id = m.league_id
     LEFT JOIN payout_platforms p ON p.id = f.platform_id
     ORDER BY coalesce(f.expected_on, m.match_date, f.paid_on), f.id`,
  )

export async function saveFee(db: Db, draft: FeeDraft, id?: number): Promise<Checked<FeeColumns>> {
  const result = validateFee(draft)
  if (result.ok) await db.batch([write('fees', result.values, id)])
  return result
}
export const deleteFee = (db: Db, id: number) => remove(db, 'fees', id)

/**
 * One deposit. What a fee had already received may belong to another tax year,
 * so that part stays on its own day and the rest becomes a fee of its own.
 */
export async function markPaid(db: Db, ids: number[], paidOn: string, payoutRef: string): Promise<void> {
  const ref = payoutRef.trim() || null
  const kept = 'match_id, kind, description, assigner_id, platform_id, expected_on, is_taxable, on_1099, notes'
  await db.batch(
    ids.flatMap((id) => [
      {
        sql: `INSERT INTO fees (${kept}, amount_cents, status, paid_cents, paid_on, payout_ref)
              SELECT ${kept}, amount_cents - paid_cents, 'paid', amount_cents - paid_cents, ?, ? FROM fees
              WHERE id = ? AND paid_cents > 0 AND paid_cents < amount_cents`,
        params: [paidOn, ref, id],
      },
      {
        sql: "UPDATE fees SET status = 'paid', amount_cents = paid_cents WHERE id = ? AND paid_cents > 0",
        params: [id],
      },
      {
        sql: `UPDATE fees SET status = 'paid', paid_cents = amount_cents, paid_on = ?, payout_ref = coalesce(?, payout_ref)
              WHERE id = ? AND coalesce(paid_cents, 0) = 0`,
        params: [paidOn, ref, id],
      },
    ]),
  )
}

type MatchForFee = ForRate & {
  id: number
  home: string
  away: string
  assigner: number | null
  platform: number | null
  lag: number | null
  sends1099: 0 | 1
}
const FOR_FEE = `SELECT m.id, m.match_date AS date, m.home_team AS home, m.away_team AS away, m.league_id AS leagueId,
    m.age_group_id AS ageGroupId, m.my_role_id AS roleId, coalesce(m.assigner_id, l.default_assigner_id) AS assigner,
    l.default_platform_id AS platform, l.pay_lag_days AS lag,
    (coalesce(a.issues_1099, 0) OR coalesce(p.issues_1099, 0)) AS sends1099
  FROM matches m LEFT JOIN leagues l ON l.id = m.league_id
  LEFT JOIN assigners a ON a.id = coalesce(m.assigner_id, l.default_assigner_id)
  LEFT JOIN payout_platforms p ON p.id = l.default_platform_id`

const startingFee = (m: MatchForFee, rates: PayRate[]): FeeDraft => {
  const rate = payRateFor(rates, m)
  return emptyFee({
    matchId: m.id,
    amount: rate ? (rate.amount_cents / 100).toFixed(2) : '',
    assignerId: String(m.assigner ?? ''),
    platformId: String(m.platform ?? ''),
    expectedOn: m.lag === null ? '' : addDays(m.date, m.lag),
    on1099: !!m.sends1099,
  })
}

export async function feeForMatch(db: Db, matchId: number): Promise<FeeDraft> {
  const [match] = await db.select<MatchForFee>(`${FOR_FEE} WHERE m.id = ?`, [matchId])
  return startingFee(match, await listPayRates(db))
}

const withoutFee = (db: Db) =>
  db.select<MatchForFee>(
    `${FOR_FEE} WHERE ${WORKED} AND NOT EXISTS (SELECT 1 FROM fees f WHERE f.match_id = m.id) ORDER BY m.match_date DESC, m.id`,
  )
export type MissingFee = Pick<MatchForFee, 'id' | 'date' | 'home' | 'away'> & { suggested: number | null }

export async function matchesWithoutFee(db: Db): Promise<MissingFee[]> {
  const rates = await listPayRates(db)
  return (await withoutFee(db)).map((m) => {
    const { id, date, home, away } = m
    return { id, date, home, away, suggested: payRateFor(rates, m)?.amount_cents ?? null }
  })
}

/** Adds the fee each of these matches would start with. Those without a pay rate are left out. */
export async function addFees(db: Db, matchIds: number[]): Promise<void> {
  const rates = await listPayRates(db)
  const batch: Statement[] = []
  for (const match of await withoutFee(db)) {
    if (!matchIds.includes(match.id)) continue
    const fee = validateFee(startingFee(match, rates))
    if (fee.ok) batch.push(write('fees', fee.values))
  }
  if (batch.length) await db.batch(batch)
}

// Drives

export async function listTrips(db: Db, inThe: number): Promise<Trip[]> {
  const trips = await db.select<Omit<Trip, 'matchIds'>>(
    `SELECT * FROM mileage_trips WHERE ${inYear('trip_date')} ORDER BY trip_date DESC, id DESC`,
    year(inThe),
  )
  const links = await db.select<{ trip_id: number; match_id: number }>(
    'SELECT trip_id, match_id FROM trip_matches ORDER BY match_id',
  )
  return trips.map((t) => ({ ...t, matchIds: links.filter((l) => l.trip_id === t.id).map((l) => l.match_id) }))
}

function tripStatements(
  { matchIds, ...columns }: TripColumns & { matchIds: number[] },
  id: number | undefined,
  at: number,
): Statement[] {
  return [
    write('mileage_trips', columns, id),
    ...(id === undefined ? [] : [{ sql: 'DELETE FROM trip_matches WHERE trip_id = ?', params: [id] }]),
    ...matchIds.map((match) => ({
      sql: 'INSERT INTO trip_matches (trip_id, match_id) VALUES (?, ?)',
      params: [id ?? { $ref: at }, match],
    })),
  ]
}

export async function saveTrip(db: Db, draft: TripDraft, id?: number): Promise<Checked<TripColumns>> {
  const result = validateTrip(draft)
  if (result.ok) await db.batch(tripStatements(result.values, id, 0))
  return result
}
export async function addTrips(db: Db, drafts: TripDraft[]): Promise<void> {
  const batch: Statement[] = []
  for (const draft of drafts) {
    const trip = validateTrip(draft)
    if (trip.ok) batch.push(...tripStatements(trip.values, undefined, batch.length))
  }
  if (batch.length) await db.batch(batch)
}
export const deleteTrip = (db: Db, id: number) => remove(db, 'mileage_trips', id)

type MatchForTrip = {
  id: number
  date: string
  home: string
  away: string
  venueId: number
  venue: string
  miles: number | null
}

/** One drive for all the matches at one venue on one day. */
async function drives(db: Db, where: string, params: Param[] = []): Promise<TripDraft[]> {
  const matches = await db.select<MatchForTrip>(
    `SELECT m.id, m.match_date AS date, m.home_team AS home, m.away_team AS away, v.id AS venueId, v.name AS venue,
            v.round_trip_miles AS miles
     FROM matches m JOIN fields f ON f.id = m.field_id JOIN venues v ON v.id = f.venue_id
     WHERE NOT EXISTS (SELECT 1 FROM trip_matches t WHERE t.match_id = m.id) AND ${where}
     ORDER BY m.match_date DESC, v.name COLLATE NOCASE, m.kickoff_at, m.id`,
    params,
  )
  const groups = new Map<string, MatchForTrip[]>()
  for (const m of matches) groups.set(`${m.date} ${m.venueId}`, [...(groups.get(`${m.date} ${m.venueId}`) ?? []), m])
  return [...groups.values()].map((group) => {
    const [first] = group
    return emptyTrip(first.date, {
      destination: first.venue,
      purpose: `Referee: ${group.map((m) => `${m.home} vs. ${m.away}`).join(', ')}`,
      miles: first.miles ? String(first.miles) : '',
      matchIds: group.map((m) => m.id),
    })
  })
}
export const matchesWithoutDrive = (db: Db) => drives(db, WORKED)

/** With the other matches there that day. Null when the match has no venue or has its drive. */
export async function tripForMatch(db: Db, matchId: number): Promise<TripDraft | null> {
  const [m] = await db.select<{ date: string }>('SELECT match_date AS date FROM matches WHERE id = ?', [matchId])
  const that = await drives(db, `(m.id = ? OR (m.match_date = ? AND ${WORKED}))`, [matchId, m.date])
  return that.find((d) => d.matchIds.includes(matchId)) ?? null
}

export const listMileageRates = (db: Db) =>
  db.select<MileageRate>('SELECT effective_from, rate_mills, source FROM mileage_rates ORDER BY effective_from DESC')

export async function saveMileageRate(db: Db, draft: MileageRateDraft): Promise<Checked<MileageRate>> {
  const result = validateRate(draft)
  if (result.ok) {
    const { effective_from, rate_mills, source } = result.values
    await db.batch([
      {
        sql: `INSERT INTO mileage_rates (effective_from, rate_mills, source) VALUES (?, ?, ?)
              ON CONFLICT (effective_from) DO UPDATE SET rate_mills = excluded.rate_mills, source = excluded.source`,
        params: [effective_from, rate_mills, source],
      },
    ])
  }
  return result
}

// Expenses

const EXPENSES = `SELECT e.*, d.deduction_cents, c.name AS category, c.schedule_c_line AS line, m.home_team AS home, m.away_team AS away
  FROM expenses e JOIN v_expense_deductions d ON d.id = e.id JOIN expense_categories c ON c.id = e.category_id
  LEFT JOIN matches m ON m.id = e.match_id`

export const listExpenses = (db: Db, inThe: number) =>
  db.select<Expense>(`${EXPENSES} WHERE ${inYear('e.spent_on')} ORDER BY e.spent_on DESC, e.id DESC`, year(inThe))
export const registrationExpenses = (db: Db, registrationId: number) =>
  db.select<Expense>(`${EXPENSES} WHERE e.registration_id = ? ORDER BY e.spent_on DESC`, [registrationId])

/** The deductible share is copied from the category when it is chosen, so a later change leaves old expenses alone. */
export async function saveExpense(
  db: Db,
  draft: ExpenseDraft,
  id?: number,
): Promise<Checked<ExpenseColumns> & { id?: number }> {
  const result = validateExpense(draft)
  if (!result.ok) return result
  const share = 'SELECT deductible_pct FROM expense_categories WHERE id = ?'
  const { category_id } = result.values
  const names = Object.keys(result.values)
  const values = Object.values(result.values) as Param[]
  const [saved] = await db.batch([
    id === undefined
      ? {
          sql: `INSERT INTO expenses (${names.join(', ')}, deductible_pct) VALUES (${names.map(() => '?').join(', ')}, (${share}))`,
          params: [...values, category_id],
        }
      : {
          sql: `UPDATE expenses SET deductible_pct = CASE WHEN category_id = ? THEN deductible_pct ELSE (${share}) END,
                ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`,
          params: [category_id, category_id, ...values, id],
        },
  ])
  return { ...result, id: id ?? saved.lastInsertId }
}

/** Gives the files that went with it. */
export async function deleteExpense(db: Db, id: number): Promise<string[]> {
  const files = await filesOf(db, { expense: id })
  await remove(db, 'expenses', id)
  return files.map((f) => f.relPath)
}

// Receipts and certificates

export type FileOwner = { expense: number } | { registration: number } | { requirement: number }
export type StoredFile = { relPath: string; originalName: string; mime: string; bytes: number; sha256: string }

function place(owner: FileOwner): [table: string, column: string, id: number] {
  if ('expense' in owner) return ['attachments', 'expense_id', owner.expense]
  if ('registration' in owner) return ['registration_files', 'registration_id', owner.registration]
  return ['registration_files', 'requirement_id', owner.requirement]
}
export function filesOf(db: Db, owner: FileOwner): Promise<(StoredFile & { id: number })[]> {
  const [table, column, id] = place(owner)
  return db.select(
    `SELECT id, rel_path AS relPath, original_name AS originalName, mime, bytes, sha256 FROM ${table} WHERE ${column} = ? ORDER BY id`,
    [id],
  )
}
export async function addFile(db: Db, owner: FileOwner, file: StoredFile): Promise<void> {
  const [table, column, id] = place(owner)
  await db.batch([
    write(table, {
      [column]: id,
      rel_path: file.relPath,
      original_name: file.originalName,
      mime: file.mime,
      bytes: file.bytes,
      sha256: file.sha256,
      added_at: Date.now(),
    }),
  ])
}
export async function removeFile(db: Db, owner: FileOwner, fileId: number): Promise<string[]> {
  const file = (await filesOf(db, owner)).find((f) => f.id === fileId)
  await remove(db, place(owner)[0], fileId)
  return file ? [file.relPath] : []
}

// One match, and the tax year

export async function matchMoney(db: Db, matchId: number) {
  const fees = (await listFees(db)).filter((f) => f.match_id === matchId)
  const trips = await db.select<TripColumns & { id: number }>(
    'SELECT t.* FROM mileage_trips t JOIN trip_matches x ON x.trip_id = t.id WHERE x.match_id = ? ORDER BY t.trip_date',
    [matchId],
  )
  const expenses = await db.select<Expense>(`${EXPENSES} WHERE e.match_id = ? ORDER BY e.spent_on`, [matchId])
  return { fees, trips, expenses }
}

export type TaxTrip = TripColumns & {
  id: number
  rate_mills: number | null
  deduction_cents: number | null
  standIn: boolean
}

export async function taxData(db: Db, inThe: number) {
  const income = (await listFees(db))
    .filter((f) => f.is_taxable && f.paid_on?.startsWith(`${inThe}-`))
    .sort((a, b) => a.paid_on!.localeCompare(b.paid_on!))
  const rates = await listMileageRates(db)
  const rows = await db.select<TripColumns & { id: number }>(
    `SELECT * FROM mileage_trips WHERE is_deductible = 1 AND ${inYear('trip_date')} ORDER BY trip_date, id`,
    year(inThe),
  )
  const trips = rows.map((t): TaxTrip => {
    const rate = rateFor(rates, t.trip_date)
    return {
      ...t,
      rate_mills: rate?.mills ?? null,
      deduction_cents: rate && Math.round((t.miles * rate.mills) / 10),
      standIn: !!rate?.standIn,
    }
  })
  const expenses = (await listExpenses(db, inThe)).reverse()
  const [settings] = await db.select<TaxYear>(
    'SELECT ss_wage_base_cents, w2_ss_wages_cents, income_tax_reserve_bp FROM tax_years WHERE year = ?',
    [inThe],
  )
  const countDrives = (await getSetting<boolean>(db, 'deduct_drives')) ?? true
  return { year: inThe, income, trips, expenses, settings: settings ?? null, countDrives }
}
export type TaxData = Awaited<ReturnType<typeof taxData>>

export async function saveTaxYear(db: Db, inThe: number, draft: TaxYearDraft): Promise<Checked<TaxYear>> {
  const result = validateTaxYear(draft)
  if (result.ok) {
    const v = result.values
    await db.batch([
      {
        sql: `INSERT INTO tax_years (year, ss_wage_base_cents, w2_ss_wages_cents, income_tax_reserve_bp) VALUES (?, ?, ?, ?)
              ON CONFLICT (year) DO UPDATE SET ss_wage_base_cents = excluded.ss_wage_base_cents,
                w2_ss_wages_cents = excluded.w2_ss_wages_cents, income_tax_reserve_bp = excluded.income_tax_reserve_bp`,
        params: [inThe, v.ss_wage_base_cents, v.w2_ss_wages_cents, v.income_tax_reserve_bp],
      },
    ])
  }
  return result
}

/** This year, and every other with something in it, newest first. */
export async function taxYears(db: Db, now: number): Promise<number[]> {
  const rows = await db.select<{ y: string }>(
    `SELECT substr(paid_on, 1, 4) AS y FROM fees WHERE paid_on IS NOT NULL
     UNION SELECT substr(trip_date, 1, 4) FROM mileage_trips UNION SELECT substr(spent_on, 1, 4) FROM expenses`,
  )
  return [...new Set([now, ...rows.map((r) => Number(r.y))])].sort((a, b) => b - a)
}

/** What the matches that fit a filter earned. */
export async function earned(db: Db, where: { sql: string; params: Param[] }): Promise<{ paid: number; owed: number }> {
  const [sums] = await db.select<{ paid: number; owed: number }>(
    `SELECT coalesce(sum(f.paid_cents), 0) AS paid,
            coalesce(sum(CASE WHEN f.status IN ('pending', 'disputed') THEN max(0, f.amount_cents - coalesce(f.paid_cents, 0)) END), 0) AS owed
     FROM fees f JOIN matches m ON m.id = f.match_id WHERE ${where.sql}`,
    where.params,
  )
  return sums
}
