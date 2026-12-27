import type { TaxData } from '@/db/finances'
import { taxCsv, taxInput } from './taxExport'

const data = {
  year: 2026,
  countDrives: true,
  settings: null,
  income: [
    {
      paid_on: '2026-10-01',
      paid_cents: 6000,
      kind: 'game',
      description: null,
      home: 'A "Reds"',
      away: 'B',
      league: 'Youth',
      platform: 'Venmo',
      payout_ref: '=1+1',
      on_1099: 1,
    },
  ],
  trips: [
    {
      trip_date: '2026-06-30',
      origin: 'Home',
      destination: 'Park, north',
      purpose: 'Referee: A vs. B',
      miles: 40.5,
      rate_mills: 725,
      deduction_cents: 2936,
      notes: null,
    },
    {
      trip_date: '2026-07-30',
      origin: 'Home',
      destination: 'X',
      purpose: 'Y',
      miles: 10,
      rate_mills: null,
      deduction_cents: null,
      notes: null,
    },
  ],
  expenses: [
    {
      spent_on: '2026-05-01',
      category: 'Meals',
      line: '24b Deductible meals',
      vendor: 'Cafe',
      description: null,
      amount_cents: 2000,
      deduction_cents: 1000,
      business_pct: 100,
      deductible_pct: 50,
    },
  ],
} as unknown as TaxData

test('every row of the year is in the file, and nothing in it runs as a formula', () => {
  expect(taxCsv(data).split('\r\n')).toEqual([
    'Type,Date,Description,Schedule C line,Miles,Rate per mile,Amount,Deduction,On a 1099,Reference',
    'Income,10/01/2026,"A ""Reds"" vs. B (Youth, Venmo)",1 Gross receipts or sales,,,60.00,,Yes,\'=1+1',
    'Drive,06/30/2026,"Home to Park, north. Referee: A vs. B",9 Car and truck expenses,40.5,0.725,,29.36,,',
    'Drive,07/30/2026,Home to X. Y,9 Car and truck expenses,10,Rate missing,,,,',
    'Expense,05/01/2026,Meals: Cafe,24b Deductible meals,,,20.00,10.00,,',
    '',
  ])
})

test('drives leave the estimate when they are not counted', () => {
  expect(taxInput(data).mileage).toEqual([
    { date: '2026-06-30', cents: 2936 },
    { date: '2026-07-30', cents: 0 },
  ])
  expect(taxInput({ ...data, countDrives: false }).mileage).toEqual([])
  const row = taxCsv({ ...data, countDrives: false }).split('\r\n')[2]
  expect(row).toBe('"Drive, not deducted",06/30/2026,"Home to Park, north. Referee: A vs. B",,40.5,0.725,,,,')
})
