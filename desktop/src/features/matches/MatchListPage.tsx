import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Page } from '@/app/Shell'
import { CardMark } from '@/components/CardMark'
import { ErrorNote } from '@/components/ui/error-note'
import type { MatchListItem, ReportStatus } from '@/db/matches'
import type { Card } from '@/domain/matches/events'
import { STATUSES } from '@/domain/matches/values'
import { formatDate, formatTime } from '@/domain/time'
import { useMatches, useWithCorrections } from './useMatches'

const REPORT: Record<ReportStatus, string> = { draft: 'Draft', final: 'Final', submitted: 'Submitted' }

export function MatchListPage() {
  const matches = useMatches()
  return (
    <Page title="Matches & Reports" action={<AddMatch />}>
      {matches.error && <ErrorNote what="Your matches could not be read." error={matches.error} />}
      {matches.data?.length === 0 && (
        <p className="max-w-prose text-muted-foreground">
          Log your first match, past or upcoming. Cards, goals and the match report are added to it afterward.
        </p>
      )}
      {!!matches.data?.length && <MatchTable matches={matches.data} />}
    </Page>
  )
}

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
  ['Date', (m) => formatDate(m.date)],
  ['Kickoff', (m) => m.kickoffAt !== null && formatTime(m.kickoffAt, m.timeZone)],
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
  ['Status', (m) => STATUSES[m.status]],
  [
    'Report',
    (m, changed) =>
      changed ? (
        <span className="text-caution">Corrections not issued</span>
      ) : (
        m.reportStatus && REPORT[m.reportStatus]
      ),
  ],
]

function MatchTable({ matches }: { matches: MatchListItem[] }) {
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
          {matches.map((m) => (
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
