import { Link } from 'react-router'
import { ErrorNote } from '@/components/ui/error-note'
import { type Due, dueIn, today } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { cn } from '@/lib/utils'
import { useRegistrations, useRequirements } from './useRegistrations'

export function DueWords({ due }: { due: Due }) {
  return <span className={cn(due.soon ? 'text-caution' : 'text-muted-foreground')}>{due.words}</span>
}

/** Registrations and requirements to act on, soonest first. Nothing at all when there are none. */
export function Renewals() {
  const registrations = useRegistrations()
  const requirements = useRequirements()
  const error = registrations.error ?? requirements.error
  if (error) return <ErrorNote what="Your registrations could not be read." error={error} />

  const now = today()
  const items = [
    ...(registrations.data ?? []).filter((r) => !r.archived).map((r) => ({ ...r, key: `r${r.id}` })),
    ...(requirements.data ?? []).map((q) => ({ ...q, key: `q${q.id}` })),
  ]
    .flatMap((item) => {
      const due = dueIn(item, now)
      return due ? [{ key: item.key, name: item.name, date: item.expires_on!, due }] : []
    })
    .sort((a, b) => a.due.days - b.due.days)
  if (!items.length) return null

  return (
    <section aria-labelledby="renewals" className="mb-10">
      <h2 id="renewals" className="mb-3 text-lg font-semibold">
        Renewals
      </h2>
      <ul className="max-w-2xl">
        {items.map(({ key, name, date, due }) => (
          <li key={key} className="grid grid-cols-[1fr_auto_6rem] gap-x-4 border-t py-2 first:border-t-0">
            <Link to="/registrations" className="min-w-0 font-medium break-words hover:underline">
              {name}
            </Link>{' '}
            <DueWords due={due} />
            <span className="text-right tabular-nums">{formatDate(date)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
