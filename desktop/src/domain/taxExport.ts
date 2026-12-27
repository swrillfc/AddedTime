import type { TaxData } from '@/db/finances'
import { FEE_KINDS, feeName, type TaxInput } from './finances'
import { formatDate } from './time'

export const taxInput = ({ year, income, trips, expenses, countDrives }: TaxData): TaxInput => ({
  year,
  income: income.map((f) => ({ date: f.paid_on!, cents: f.paid_cents ?? 0 })),
  mileage: countDrives ? trips.map((t) => ({ date: t.trip_date, cents: t.deduction_cents ?? 0 })) : [],
  expenses: expenses.map((e) => ({ date: e.spent_on, cents: e.deduction_cents })),
})

/** A spreadsheet runs text that starts like a formula, unless it is marked as text. */
function cell(value: string | number | null): string {
  const text = String(value ?? '')
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
const dollars = (cents: number | null) => (cents === null ? null : (cents / 100).toFixed(2))

/** Every row behind the year's totals, for a spreadsheet or a tax preparer. */
export function taxCsv({ income, trips, expenses, countDrives }: TaxData): string {
  const rows = [
    [
      'Type',
      'Date',
      'Description',
      'Schedule C line',
      'Miles',
      'Rate per mile',
      'Amount',
      'Deduction',
      'On a 1099',
      'Reference',
    ],
    ...income.map((f) => {
      const from = [f.league, f.platform].filter(Boolean).join(', ')
      const name = f.kind === 'game' ? feeName(f) : `${FEE_KINDS[f.kind]}: ${feeName(f)}`
      return [
        'Income',
        formatDate(f.paid_on!),
        `${name}${from && ` (${from})`}`,
        '1 Gross receipts or sales',
        null,
        null,
        dollars(f.paid_cents),
        null,
        f.on_1099 ? 'Yes' : 'No',
        f.payout_ref,
      ]
    }),
    ...trips.map((t) => [
      countDrives ? 'Drive' : 'Drive, not deducted',
      formatDate(t.trip_date),
      `${t.origin} to ${t.destination}. ${t.purpose}`,
      countDrives ? '9 Car and truck expenses' : null,
      t.miles,
      t.rate_mills === null ? 'Rate missing' : (t.rate_mills / 1000).toFixed(3),
      null,
      countDrives ? dollars(t.deduction_cents) : null,
      null,
      null,
    ]),
    ...expenses.map((e) => [
      'Expense',
      formatDate(e.spent_on),
      [e.category, [e.vendor, e.description].filter(Boolean).join(', ')].filter(Boolean).join(': '),
      e.line,
      null,
      null,
      dollars(e.amount_cents),
      dollars(e.deduction_cents),
      null,
      null,
    ]),
  ]
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}
