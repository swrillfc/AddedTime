import { type ReactNode, useId } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router'
import { Page } from '@/app/Shell'
import { Select } from '@/components/ui/input'
import { taxYears } from '@/db/finances'
import { DrivesTab } from './DrivesTab'
import { ExpensesTab } from './ExpensesTab'
import { FeesTab } from './FeesTab'
import { PayRatesTab } from './PayRatesTab'
import { TaxesTab } from './TaxesTab'
import { thisYear, useMoney, useYear } from './useFinances'

const TABS = [
  { path: '', label: 'Fees' },
  { path: '/drives', label: 'Drives' },
  { path: '/expenses', label: 'Expenses' },
  { path: '/taxes', label: 'Taxes' },
  { path: '/rates', label: 'Pay rates' },
]

export function FinancesPage() {
  const { search } = useLocation()
  return (
    <Page title="Finances & Taxes" action={<YearChoice />}>
      <nav aria-label="Finances" className="mb-6 flex gap-6 border-b">
        {TABS.map(({ path, label }) => (
          <NavLink
            key={path}
            to={{ pathname: `/finances${path}`, search }}
            end
            aria-current="true" // the sidebar link is the current page
            className="-mb-px border-b-2 border-transparent pb-2 text-muted-foreground hover:text-foreground aria-[current=true]:border-primary aria-[current=true]:text-foreground"
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<FeesTab />} />
        <Route path="drives" element={<DrivesTab />} />
        <Route path="expenses" element={<ExpensesTab />} />
        <Route path="taxes" element={<TaxesTab />} />
        <Route path="rates" element={<PayRatesTab />} />
        <Route path="*" element={<Navigate to="/finances" replace />} />
      </Routes>
    </Page>
  )
}

function YearChoice() {
  const [year, setYear] = useYear()
  const { data = [] } = useMoney(['years'], (db) => taxYears(db, thisYear()))
  const years = [...new Set([...data, year])].sort((a, b) => b - a)
  return (
    <Select aria-label="Year" className="w-28" value={year} onChange={(e) => setYear(Number(e.target.value))}>
      {years.map((y) => (
        <option key={y}>{y}</option>
      ))}
    </Select>
  )
}

export function Section({
  title,
  total,
  action,
  children,
}: {
  title: string
  total?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mb-12">
      <header className="mb-3 flex items-center gap-4">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {total && <span className="text-lg tabular-nums">{total}</span>}
        <div className="ml-auto flex gap-2">{action}</div>
      </header>
      {children}
    </section>
  )
}

export const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="max-w-prose text-muted-foreground">{children}</p>
)
