import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { FilterBar, NothingFits, useMatchYears } from '@/app/FilterBar'
import { Page } from '@/app/Shell'
import { CardMark } from '@/components/CardMark'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import type { MatchListItem, ReportStatus } from '@/db/matches'
import type { Card } from '@/domain/matches/events'
import { STATUSES } from '@/domain/matches/values'
import { formatDate, formatTime } from '@/domain/time'
import { count } from '@/lib/format'
import { useMatches, useWithCorrections } from './useMatches'

const REPORT: Record<ReportStatus, string> = { draft: 'Draft', final: 'Final', submitted: 'Submitted' }

export function MatchListPage() {
  const matches = useMatches()
  const years = useMatchYears()
  const error = matches.error ?? years.error
  const empty = years.data?.length === 0
  return (
    <Page title="Matches & Reports" action={<AddMatch />}>
      {error && <ErrorNote what="Your matches could not be read." error={error} />}
      {empty && <FirstMatch />}
      {years.data && !empty && <FilterBar shown={matches.data?.length} />}
      {!empty && matches.data?.length === 0 && <NothingFits />}
      {!!matches.data?.length && <MatchTable matches={matches.data} />}
    </Page>
  )
}

export const FirstMatch = () => (
  <p className="max-w-prose text-muted-foreground">
    Log your first match, past or upcoming. Cards, goals and the match report are added to it afterwards.
  </p>
)

export function AddMatch() {
  return (
    <Link
      to="/matches/new"
      className="inline-flex h-9 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/85"
    >
      Add match
    </Link>
  )
}

const COLUMNS: [string, (m: MatchListItem, changed: boolean) => ReactNode][] = [
  [
    'Kickoff',
    (m) => (
      <>
        <div>{formatDate(m.date)}</div>
        {m.kickoffAt !== null && <div className="text-muted-foreground">{formatTime(m.kickoffAt, m.timeZone)}</div>}
      </>
    ),
  ],
  [
    'Match',
    (m) => (
      <Link to={`/matches/${m.id}`} className="font-medium hover:underline">
        {m.home} vs. {m.away}
      </Link>
    ),
  ],
  ['Score', (m) => m.ftHome !== null && `${m.ftHome} : ${m.ftAway}`],
  ['Role', (m) => m.role],
  ['League', (m) => [m.league, m.ageGroup].filter(Boolean).join(', ')],
  ['Field', (m) => [m.venue, m.field].filter(Boolean).join(', ')],
  ['Cards', (m) => <Cards yellows={m.yellows} reds={m.reds} />],
  [
    'Status',
    (m, changed) => (
      <>
        <div>{STATUSES[m.status]}</div>
        {changed ? (
          <div className="text-caution">Corrections not issued</div>
        ) : (
          m.reportStatus && <div className="text-muted-foreground">{REPORT[m.reportStatus]}</div>
        )}
      </>
    ),
  ],
]

/** Drawing years of matches at once takes a noticeable moment, and the newest are what is usually wanted. */
const AT_FIRST = 200

function MatchTable({ matches }: { matches: MatchListItem[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? matches : matches.slice(0, AT_FIRST)
  const { data: corrections } = useWithCorrections()
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b">
            {COLUMNS.map(([label]) => (
              <th key={label} className="py-2 pr-5 font-medium whitespace-nowrap">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((m) => (
            <tr key={m.id} className="border-b hover:bg-muted/40">
              {COLUMNS.map(([label, cell]) => (
                <td
                  key={label}
                  className={
                    label === 'Match' || label === 'League' || label === 'Field'
                      ? 'min-w-32 py-2 pr-5'
                      : 'py-2 pr-5 whitespace-nowrap tabular-nums'
                  }
                >
                  {cell(m, !!corrections?.has(m.id))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length < matches.length && (
        <Button variant="outline" className="mt-4" onClick={() => setAll(true)}>
          Show all {count(matches.length, 'match', 'matches')}
        </Button>
      )}
    </div>
  )
}

function Cards({ yellows, reds }: { yellows: number; reds: number }) {
  const cards = (card: Card, n: number) =>
    n > 0 && (
      <span className="mr-3 inline-flex items-center gap-1.5">
        <CardMark card={card} />
        {n}
      </span>
    )
  return (
    <>
      {cards('yellow', yellows)}
      {cards('red', reds)}
    </>
  )
}
