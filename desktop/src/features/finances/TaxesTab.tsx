import { useMutation } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { type ReactNode, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Switch } from '@/components/ui/switch'
import { type TaxData, taxData } from '@/db/finances'
import { saveSetting } from '@/db/settings'
import { type Estimate, estimateTax } from '@/domain/finances'
import { taxCsv, taxInput } from '@/domain/taxExport'
import { formatDate, formatDateLong } from '@/domain/time'
import { formatCents } from '@/lib/format'
import { miles } from './DrivesTab'
import { TaxYearDialog } from './dialogs'
import { Quiet, Section } from './FinancesPage'
import { useMoney, useYear } from './useFinances'

const NONE = { ss_wage_base_cents: 0, w2_ss_wages_cents: 0, income_tax_reserve_bp: 0 }

export function TaxesTab() {
  const [year] = useYear()
  const { data, error } = useMoney(['taxes', year], (db) => taxData(db, year))
  const [changing, setChanging] = useState(false)
  if (error) return <ErrorNote what="This tax year could not be read." error={error} />
  if (!data) return null
  const estimate = estimateTax(taxInput(data), data.settings ?? NONE)
  return (
    <>
      <Profit data={data} estimate={estimate} />
      <Section
        title="Tax to set aside"
        action={
          <Button variant="outline" onClick={() => setChanging(true)}>
            Change
          </Button>
        }
      >
        {data.settings ? (
          <SetAside data={data} estimate={estimate} />
        ) : (
          <Quiet>
            Add the {year} Social Security wage base to see this. The Social Security Administration sets it each
            autumn.
          </Quiet>
        )}
      </Section>
      {changing && <TaxYearDialog year={year} settings={data.settings} onClose={() => setChanging(false)} />}
    </>
  )
}

function Row({ label, note, amount, strong }: { label: string; note?: ReactNode; amount: string; strong?: boolean }) {
  return (
    <tr className={strong ? 'border-t-2 border-input font-semibold' : 'border-t first:border-t-0'}>
      <th scope="row" className="py-2 pr-6 text-left font-[inherit]">
        {label}
      </th>
      <td className="py-2 pr-6 text-sm font-normal text-muted-foreground">{note}</td>
      <td className="py-2 text-right tabular-nums">{amount}</td>
    </tr>
  )
}

function Profit({ data, estimate }: { data: TaxData; estimate: Estimate }) {
  const db = useDb()
  const { year, income, trips, expenses, countDrives } = data
  const count = useWrite((on: boolean) => saveSetting(db, 'deduct_drives', on))
  const save = useMutation({
    networkMode: 'always',
    mutationFn: () =>
      invoke<boolean>('save_csv', { fileName: `Added Time taxes ${year}.csv`, text: taxCsv(data) }).catch((e) => {
        throw new Error(String(e))
      }),
  })
  const on1099 = income.reduce((sum, f) => sum + (f.on_1099 ? (f.paid_cents ?? 0) : 0), 0)
  const lines = new Map<string, number>()
  for (const e of expenses) {
    const line = e.line ? `Line ${e.line}` : `${e.category} (no Schedule C line)`
    lines.set(line, (lines.get(line) ?? 0) + e.deduction_cents)
  }
  const driven = trips.reduce((sum, t) => sum + t.miles, 0)
  const problems = [
    countDrives &&
      trips.some((t) => t.standIn) &&
      `The ${year} mileage rate has not been added, so an earlier one is used.`,
    countDrives &&
      trips.some((t) => t.deduction_cents === null) &&
      'Some drives have no mileage rate, so they are not deducted.',
  ].filter(Boolean)

  return (
    <Section
      title={`Profit in ${year}`}
      action={
        <>
          <span role="status" className="self-center text-muted-foreground">
            {save.data && 'Saved.'}
          </span>
          <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate()}>
            Save for a spreadsheet
          </Button>
        </>
      }
    >
      {save.error && <ErrorNote what="The file could not be saved." error={save.error} />}
      {problems.map((p) => (
        <p key={String(p)} className="mb-2 text-caution">
          {p}
        </p>
      ))}
      <table aria-label="Profit" className="w-full max-w-3xl">
        <tbody>
          <Row
            label="Income received"
            note={on1099 > 0 && `${formatCents(on1099)} expected on 1099s`}
            amount={formatCents(estimate.gross)}
          />
          {countDrives && trips.length > 0 && (
            <Row
              label="Line 9 Car and truck expenses"
              note={miles(driven)}
              amount={formatCents(0 - estimate.mileage)}
            />
          )}
          {[...lines]
            .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
            .map(([line, cents]) => (
              <Row key={line} label={line} amount={formatCents(0 - cents)} />
            ))}
          <Row strong label="Net profit" amount={formatCents(estimate.net)} />
        </tbody>
      </table>
      <label className="mt-6 flex items-center gap-2">
        <Switch checked={countDrives} disabled={count.isPending} onCheckedChange={(on) => count.mutate(on)} />
        Deduct drives
      </label>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">
        The IRS treats many drives between home and work as commuting, which is not deductible. Whether yours count
        depends on where you live and work, so ask a tax preparer. This switch only changes the estimate; the log stays.
      </p>
    </Section>
  )
}

function SetAside({ data, estimate }: { data: TaxData; estimate: Estimate }) {
  const { settings, year } = data
  const { base, seTax, reserve, quarters } = estimate
  return (
    <>
      <table aria-label="Tax to set aside" className="w-full max-w-3xl">
        <tbody>
          <Row
            label="Self-employment tax"
            note={base ? `15.3% of ${formatCents(base)}, up to the wage base` : 'None below $400.00 of net earnings'}
            amount={formatCents(seTax)}
          />
          <Row
            label="Income tax to set aside"
            note={
              settings!.income_tax_reserve_bp
                ? `${settings!.income_tax_reserve_bp / 100}% of profit after half of the above`
                : 'No percentage chosen'
            }
            amount={formatCents(reserve)}
          />
          <Row strong label="Total" amount={formatCents(seTax + reserve)} />
        </tbody>
      </table>
      <h3 className="mt-8 mb-2 font-semibold">By payment period</h3>
      <table aria-label="Payment periods" className="w-full max-w-3xl text-left">
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b">
            <th className="py-2 font-medium">Earned</th>
            <th className="py-2 font-medium">Payment due</th>
            <th className="py-2 text-right font-medium">Set aside</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {quarters.map((q) => (
            <tr key={q.from} className="border-b">
              <td className="py-2">{`${formatDate(q.from)} to ${formatDate(q.to)}`}</td>
              <td className="py-2">{formatDateLong(q.due)}</td>
              <td className="py-2 text-right">{formatCents(q.setAside)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        A planning estimate for {year}, not tax advice. A date on a weekend or holiday moves to the next business day.
        The extra Medicare tax on high earnings is not included.
      </p>
    </>
  )
}
